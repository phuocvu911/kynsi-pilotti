package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/owner"
)

const (
	accessCookie  = "access_token"
	refreshCookie = "refresh_token"
	maxBodyBytes  = 16 << 10
)

func login(db *pgxpool.Pool, config Config) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body struct{ Email, Password string }
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes)).Decode(&body); err != nil {
			writeError(w, http.StatusBadRequest, "send an email and password as JSON")
			return
		}
		token, err := owner.Login(r.Context(), db, config.Now(), body.Email, body.Password)
		if errors.Is(err, owner.ErrWrongLogin) {
			writeError(w, http.StatusUnauthorized, err.Error())
			return
		}
		if err != nil {
			internalError(w, r, err)
			return
		}
		sendTokens(w, r, config, token)
	}
}

// registration says whether the owner's login can still be made.
func registration(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		exists, err := owner.Exists(r.Context(), db)
		if err != nil {
			internalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]bool{"open": !exists})
	}
}

// register makes the owner's login and logs them in.
func register(db *pgxpool.Pool, config Config) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body struct{ Email, Password string }
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes)).Decode(&body); err != nil {
			writeError(w, http.StatusBadRequest, "send an email and password as JSON")
			return
		}
		token, err := owner.Register(r.Context(), db, config.Now(), body.Email, body.Password)
		if errors.Is(err, owner.ErrInvalidEmail) || errors.Is(err, owner.ErrInvalidPassword) {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		if errors.Is(err, owner.ErrOwnerExists) {
			writeError(w, http.StatusConflict, err.Error())
			return
		}
		if err != nil {
			internalError(w, r, err)
			return
		}
		sendTokens(w, r, config, token)
	}
}

func logout(db *pgxpool.Pool, config Config) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if err := owner.Logout(r.Context(), db, cookieValue(r, refreshCookie)); err != nil {
			internalError(w, r, err)
			return
		}
		clearTokens(w, config)
		w.WriteHeader(http.StatusNoContent)
	}
}

// refresh swaps the browser's refresh token for a new access token and the next refresh token.
func refresh(db *pgxpool.Pool, config Config) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		next, err := owner.Refresh(r.Context(), db, config.Now(), cookieValue(r, refreshCookie))
		if errors.Is(err, owner.ErrLoginEnded) {
			clearTokens(w, config)
			writeError(w, http.StatusUnauthorized, err.Error())
			return
		}
		if err != nil {
			internalError(w, r, err)
			return
		}
		sendTokens(w, r, config, next)
	}
}

// sendTokens answers with a new access token and refreshToken, both as cookies.
func sendTokens(w http.ResponseWriter, r *http.Request, config Config, refreshToken string) {
	accessToken, err := owner.NewAccessToken(config.JWTSecret, config.Now())
	if err != nil {
		internalError(w, r, err)
		return
	}
	setCookie(w, config, accessCookie, accessToken, int(owner.AccessLength.Seconds()))
	setCookie(w, config, refreshCookie, refreshToken, int(owner.RefreshLength.Seconds()))
	w.WriteHeader(http.StatusNoContent)
}

func clearTokens(w http.ResponseWriter, config Config) {
	setCookie(w, config, accessCookie, "", -1)
	setCookie(w, config, refreshCookie, "", -1)
}

func setCookie(w http.ResponseWriter, config Config, name, value string, maxAge int) {
	http.SetCookie(w, &http.Cookie{
		Name:     name,
		Value:    value,
		Path:     "/api",
		MaxAge:   maxAge,
		HttpOnly: true,
		Secure:   !config.AllowHTTPCookies,
		SameSite: http.SameSiteLaxMode,
	})
}

func me(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		email, err := owner.Email(r.Context(), db)
		if err != nil {
			internalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"email": email})
	}
}

// requireOwner lets a request through only with a valid access token.
func requireOwner(config Config, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := owner.CheckAccessToken(config.JWTSecret, config.Now(), cookieValue(r, accessCookie)); err != nil {
			writeError(w, http.StatusUnauthorized, "log in first")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func cookieValue(r *http.Request, name string) string {
	cookie, err := r.Cookie(name)
	if err != nil {
		return ""
	}
	return cookie.Value
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	data, err := json.Marshal(value)
	if err != nil {
		slog.Error("encode response", "error", err)
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_, _ = w.Write(data)
}

func writeError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}

func internalError(w http.ResponseWriter, r *http.Request, err error) {
	// The app gives up a load when its screen closes or loads again, so nobody
	// waits for the answer. A change it gives up on may be lost, so that is logged.
	abandonedLoad := r.Method == http.MethodGet &&
		errors.Is(r.Context().Err(), context.Canceled) && errors.Is(err, context.Canceled)
	if !abandonedLoad {
		slog.ErrorContext(r.Context(), "request failed", "method", r.Method, "path", r.URL.Path, "error", err)
	}
	writeError(w, http.StatusInternalServerError, "something went wrong")
}
