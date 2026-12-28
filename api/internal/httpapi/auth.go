package httpapi

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/owner"
)

const (
	sessionCookie = "session"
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
		setSessionCookie(w, config, token, int(owner.SessionLength.Seconds()))
		w.WriteHeader(http.StatusNoContent)
	}
}

func logout(db *pgxpool.Pool, config Config) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if err := owner.Logout(r.Context(), db, sessionToken(r)); err != nil {
			internalError(w, r, err)
			return
		}
		setSessionCookie(w, config, "", -1)
		w.WriteHeader(http.StatusNoContent)
	}
}

func setSessionCookie(w http.ResponseWriter, config Config, token string, maxAge int) {
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookie,
		Value:    token,
		Path:     "/",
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

// requireOwner lets a request through only with a valid session.
func requireOwner(db *pgxpool.Pool, config Config, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		err := owner.CheckSession(r.Context(), db, config.Now(), sessionToken(r))
		if errors.Is(err, owner.ErrNoSession) {
			writeError(w, http.StatusUnauthorized, "log in first")
			return
		}
		if err != nil {
			internalError(w, r, err)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func sessionToken(r *http.Request) string {
	cookie, err := r.Cookie(sessionCookie)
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
	slog.ErrorContext(r.Context(), "request failed", "method", r.Method, "path", r.URL.Path, "error", err)
	writeError(w, http.StatusInternalServerError, "something went wrong")
}
