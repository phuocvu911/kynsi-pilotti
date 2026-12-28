package httpapi_test

import (
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"
	"uuid"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/httpapi"
)

// newLoggedInAPIAt is newLoggedInAPI with a clock that the test moves by changing now.
func newLoggedInAPIAt(t *testing.T, now *time.Time) *testAPI {
	t.Helper()
	api := newAPI(t, func(c *httpapi.Config) { c.Now = func() time.Time { return *now } })
	api.setOwner(ownerEmail, ownerPassword)
	if status, body := api.login(ownerEmail, ownerPassword); status != http.StatusNoContent {
		t.Fatalf("login: got %d %s, want 204", status, body)
	}
	return api
}

func TestAccessLasts15MinutesUntilRefreshed(t *testing.T) {
	t.Parallel()
	now := time.Date(2027, time.January, 1, 9, 0, 0, 0, time.UTC)
	api := newLoggedInAPIAt(t, &now)

	now = time.Date(2027, time.January, 1, 9, 14, 59, 0, time.UTC)
	api.wantStatus(http.MethodGet, "/api/me", http.StatusOK)
	now = time.Date(2027, time.January, 1, 9, 15, 0, 0, time.UTC)
	api.wantStatus(http.MethodGet, "/api/me", http.StatusUnauthorized)

	api.wantStatus(http.MethodPost, "/api/refresh", http.StatusNoContent)
	api.wantStatus(http.MethodGet, "/api/me", http.StatusOK)
}

func TestRefreshIsRefusedWithoutALogin(t *testing.T) {
	t.Parallel()
	api := newAPI(t)
	api.setOwner(ownerEmail, ownerPassword)

	api.wantStatus(http.MethodPost, "/api/refresh", http.StatusUnauthorized)
}

func TestLogoutEndsTheLogin(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	stolen := api.cookie("refresh_token")

	api.wantStatus(http.MethodPost, "/api/logout", http.StatusNoContent)

	api.wantStatus(http.MethodGet, "/api/me", http.StatusUnauthorized)
	if api.cookie("access_token") != nil || api.cookie("refresh_token") != nil {
		t.Error("the browser still has a login cookie")
	}
	api.setCookie(stolen)
	api.wantStatus(http.MethodPost, "/api/refresh", http.StatusUnauthorized)
	api.wantStatus(http.MethodPost, "/api/logout", http.StatusNoContent)
}

func TestReplacingTheLoginEndsOldLogins(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)

	api.setOwner(ownerEmail, "a brand new password")

	api.wantStatus(http.MethodPost, "/api/refresh", http.StatusUnauthorized)
	if status, _ := api.login(ownerEmail, ownerPassword); status != http.StatusUnauthorized {
		t.Errorf("login with the old password: got %d, want 401", status)
	}
	if status, _ := api.login(ownerEmail, "a brand new password"); status != http.StatusNoContent {
		t.Errorf("login with the new password: got %d, want 204", status)
	}
}

func TestEachRefreshReplacesTheRefreshToken(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)

	seen := map[string]bool{api.cookie("refresh_token").Value: true}
	for range 3 {
		api.wantStatus(http.MethodPost, "/api/refresh", http.StatusNoContent)
		token := api.cookie("refresh_token").Value
		if _, err := uuid.Parse(token); err != nil {
			t.Errorf("the refresh token %q is not a UUID: %v", token, err)
		}
		if seen[token] {
			t.Errorf("the refresh token %q was given out twice", token)
		}
		seen[token] = true
	}
}

func TestUsedRefreshTokenEndsTheLogin(t *testing.T) {
	t.Parallel()
	victim := newLoggedInAPI(t)
	otherDevice := victim.newBrowser()
	otherDevice.login(ownerEmail, ownerPassword)
	thief := victim.newBrowser()
	thief.setCookie(victim.cookie("refresh_token"))
	victim.wantStatus(http.MethodPost, "/api/refresh", http.StatusNoContent)
	victim.wantStatus(http.MethodPost, "/api/refresh", http.StatusNoContent)

	thief.wantStatus(http.MethodPost, "/api/refresh", http.StatusUnauthorized)

	victim.wantStatus(http.MethodPost, "/api/refresh", http.StatusUnauthorized)
	if victim.cookie("access_token") != nil || victim.cookie("refresh_token") != nil {
		t.Error("the browser still has a login cookie")
	}
	otherDevice.wantStatus(http.MethodPost, "/api/refresh", http.StatusNoContent)
	if status, _ := victim.login(ownerEmail, ownerPassword); status != http.StatusNoContent {
		t.Errorf("logging in again: got %d, want 204", status)
	}
}

func TestThiefWhoRefreshesFirstIsLoggedOutToo(t *testing.T) {
	t.Parallel()
	victim := newLoggedInAPI(t)
	thief := victim.newBrowser()
	thief.setCookie(victim.cookie("refresh_token"))
	thief.wantStatus(http.MethodPost, "/api/refresh", http.StatusNoContent)

	victim.wantStatus(http.MethodPost, "/api/refresh", http.StatusUnauthorized)

	thief.wantStatus(http.MethodPost, "/api/refresh", http.StatusUnauthorized)
}

func TestRefreshTokenUsedTwiceAtOnceEndsTheLogin(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	token := api.cookie("refresh_token")

	var browsers []*testAPI
	var running sync.WaitGroup
	for range 12 {
		browser := api.newBrowser()
		browser.setCookie(token)
		browsers = append(browsers, browser)
		running.Go(func() { browser.do(http.MethodPost, "/api/refresh", "") })
	}
	running.Wait()

	for _, browser := range browsers {
		browser.wantStatus(http.MethodPost, "/api/refresh", http.StatusUnauthorized)
	}
}

func TestUsedRefreshTokenEndsTheLoginDuringARefresh(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	for range 10 {
		victim, thief := api.newBrowser(), api.newBrowser()
		victim.login(ownerEmail, ownerPassword)
		thief.setCookie(victim.cookie("refresh_token"))
		victim.wantStatus(http.MethodPost, "/api/refresh", http.StatusNoContent)

		var running sync.WaitGroup
		running.Go(func() { thief.wantStatus(http.MethodPost, "/api/refresh", http.StatusUnauthorized) })
		running.Go(func() {
			// Allowed if it arrives before the thief's.
			if status, body := victim.do(http.MethodPost, "/api/refresh", ""); status != http.StatusNoContent && status != http.StatusUnauthorized {
				t.Errorf("refresh: got %d %s, want 204 or 401", status, body)
			}
		})
		running.Wait()

		victim.wantStatus(http.MethodPost, "/api/refresh", http.StatusUnauthorized)
	}
}

func TestRefreshTokenLasts30DaysFromTheLastRefresh(t *testing.T) {
	t.Parallel()
	now := time.Date(2027, time.January, 1, 9, 0, 0, 0, time.UTC)
	api := newLoggedInAPIAt(t, &now)

	now = time.Date(2027, time.January, 31, 8, 59, 0, 0, time.UTC)
	api.wantStatus(http.MethodPost, "/api/refresh", http.StatusNoContent)
	now = time.Date(2027, time.March, 2, 8, 58, 0, 0, time.UTC)
	api.wantStatus(http.MethodPost, "/api/refresh", http.StatusNoContent)
	now = time.Date(2027, time.April, 1, 8, 58, 0, 0, time.UTC)
	api.wantStatus(http.MethodPost, "/api/refresh", http.StatusUnauthorized)
}

// Does by hand what owner.Set does, and pauses between its two statements while a login arrives.
func TestLoginDuringAPasswordChangeIsRefused(t *testing.T) {
	t.Parallel()
	now := time.Date(2027, time.January, 1, 9, 0, 0, 0, time.UTC)
	api := newLoggedInAPIAt(t, &now)
	now = time.Date(2027, time.March, 1, 9, 0, 0, 0, time.UTC) // The first login has expired.
	change, err := api.pool.Begin(t.Context())
	if err != nil {
		t.Fatalf("begin: %v", err)
	}
	defer func() { _ = change.Rollback(t.Context()) }()
	if _, err := change.Exec(t.Context(), "UPDATE owner SET password_hash = 'the new one'"); err != nil {
		t.Fatalf("change the password: %v", err)
	}

	status := make(chan int, 1)
	go func() {
		got, _ := api.login(ownerEmail, ownerPassword)
		status <- got
	}()
	for waiting := false; !waiting; time.Sleep(5 * time.Millisecond) {
		if err := api.pool.QueryRow(t.Context(), `SELECT EXISTS (SELECT FROM pg_stat_activity
			WHERE $1 = ANY (pg_blocking_pids(pid)))`, change.Conn().PgConn().PID()).Scan(&waiting); err != nil {
			t.Fatalf("look for the waiting login: %v", err)
		}
		if len(status) > 0 {
			t.Fatalf("the login did not wait for the password change: got %d", <-status)
		}
	}
	if _, err := change.Exec(t.Context(), "DELETE FROM logins"); err != nil {
		t.Fatalf("end the logins: %v", err)
	}
	if err := change.Commit(t.Context()); err != nil {
		t.Fatalf("commit: %v", err)
	}

	if got := <-status; got != http.StatusUnauthorized {
		t.Errorf("login with the old password: got %d, want 401", got)
	}
}

func TestLogoutEndsTheLoginOfAThiefWhoRefreshedFirst(t *testing.T) {
	t.Parallel()
	victim := newLoggedInAPI(t)
	thief := victim.newBrowser()
	thief.setCookie(victim.cookie("refresh_token"))
	thief.wantStatus(http.MethodPost, "/api/refresh", http.StatusNoContent)

	victim.wantStatus(http.MethodPost, "/api/logout", http.StatusNoContent)

	thief.wantStatus(http.MethodPost, "/api/refresh", http.StatusUnauthorized)
}

func TestLeakedDatabaseCannotBeUsedToLogIn(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)

	var stored []byte
	if err := api.pool.QueryRow(t.Context(), "SELECT token_hash FROM refresh_tokens").Scan(&stored); err != nil {
		t.Fatalf("read the stored token: %v", err)
	}
	if strings.Contains(string(stored), api.cookie("refresh_token").Value) {
		t.Error("the database holds the refresh token itself, want only its hash")
	}
}

func TestForgedAccessTokenIsRefused(t *testing.T) {
	t.Parallel()
	api := newAPI(t)
	// Both claim {"sub":"owner","exp":4102444800}, which is the year 2100.
	for name, token := range map[string]string{
		"signed with another secret": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJvd25lciIsImV4cCI6NDEwMjQ0NDgwMH0.RCsVoGjuGbPQwg5_wWv24g8pbUZDZUh19uKSF4TCqac",
		"not signed":                 "eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJzdWIiOiJvd25lciIsImV4cCI6NDEwMjQ0NDgwMH0.",
	} {
		t.Run(name, func(t *testing.T) {
			browser := api.newBrowser()
			browser.setCookie(&http.Cookie{Name: "access_token", Value: token})
			browser.wantStatus(http.MethodGet, "/api/me", http.StatusUnauthorized)
		})
	}
}

func TestLoginCookiesAreHiddenFromScriptsAndPlainHTTP(t *testing.T) {
	t.Parallel()
	for name, allowHTTP := range map[string]bool{"by default": false, "with plain HTTP allowed": true} {
		t.Run(name, func(t *testing.T) {
			api := newAPI(t, func(c *httpapi.Config) { c.AllowHTTPCookies = allowHTTP })
			api.setOwner(ownerEmail, ownerPassword)

			res, err := api.client.Post(api.url+"/api/login", "application/json",
				strings.NewReader(`{"email":"owner@example.com","password":"correct horse battery"}`))
			if err != nil {
				t.Fatalf("POST /api/login: %v", err)
			}
			_ = res.Body.Close()

			maxAges := map[string]int{}
			for _, cookie := range res.Cookies() {
				maxAges[cookie.Name] = cookie.MaxAge
				if !cookie.HttpOnly || cookie.Secure == allowHTTP || cookie.SameSite != http.SameSiteLaxMode {
					t.Errorf("%s: got HttpOnly=%t Secure=%t SameSite=%d, want HttpOnly=true Secure=%t and Lax",
						cookie.Name, cookie.HttpOnly, cookie.Secure, cookie.SameSite, !allowHTTP)
				}
			}
			if len(maxAges) != 2 || maxAges["access_token"] != 900 || maxAges["refresh_token"] != 2_592_000 {
				t.Errorf("got cookies lasting %v seconds, want 15 minutes of access and 30 days of refresh", maxAges)
			}
		})
	}
}
