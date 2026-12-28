package httpapi_test

import (
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/httpapi"
)

const (
	ownerEmail    = "owner@example.com"
	ownerPassword = "correct horse battery"
)

func TestOwnerLogsInAndStaysLoggedIn(t *testing.T) {
	t.Parallel()
	api := newAPI(t)
	api.setOwner(ownerEmail, ownerPassword)

	if status, body := api.login(ownerEmail, ownerPassword); status != http.StatusNoContent {
		t.Fatalf("login: got %d %s, want 204", status, body)
	}

	status, body := api.do(http.MethodGet, "/api/me", "")
	if status != http.StatusOK || body != `{"email":"owner@example.com"}` {
		t.Errorf("GET /api/me: got %d %s, want 200 with the owner's email", status, body)
	}
}

func TestOwnerDataIsRefusedWithoutLogin(t *testing.T) {
	t.Parallel()
	api := newAPI(t)
	api.setOwner(ownerEmail, ownerPassword)

	for _, request := range [][2]string{
		{http.MethodGet, "/api/me"},
		{http.MethodGet, "/api/workers"},
		{http.MethodPost, "/api/workers"},
		{http.MethodGet, "/api/sales/2026-12-28"},
		{http.MethodPut, "/api/sales/2026-12-28/1"},
		{http.MethodGet, "/api/any-other-path"},
	} {
		if status, body := api.do(request[0], request[1], ""); status != http.StatusUnauthorized {
			t.Errorf("%s %s: got %d %s, want 401", request[0], request[1], status, body)
		}
	}
}

func TestWrongLoginIsRefused(t *testing.T) {
	t.Parallel()
	api := newAPI(t)
	api.setOwner(ownerEmail, ownerPassword)

	for name, login := range map[string][2]string{
		"wrong password": {ownerEmail, "wrong horse battery"},
		"unknown email":  {"someone@example.com", ownerPassword},
	} {
		t.Run(name, func(t *testing.T) {
			status, body := api.login(login[0], login[1])
			if status != http.StatusUnauthorized || body != `{"error":"wrong email or password"}` {
				t.Errorf("login: got %d %s, want 401 that does not say which part is wrong", status, body)
			}
			if status, _ := api.do(http.MethodGet, "/api/me", ""); status != http.StatusUnauthorized {
				t.Errorf("GET /api/me afterwards: got %d, want 401", status)
			}
		})
	}
}

func TestLoginIsRefusedBeforeTheOwnerIsSet(t *testing.T) {
	t.Parallel()
	api := newAPI(t)

	if status, body := api.login(ownerEmail, ownerPassword); status != http.StatusUnauthorized {
		t.Errorf("login: got %d %s, want 401", status, body)
	}
}

func TestOwnerEmailIgnoresCaseAndSpaces(t *testing.T) {
	t.Parallel()
	api := newAPI(t)
	api.setOwner("Owner@Example.com", ownerPassword)

	if status, body := api.login(" owner@example.COM ", ownerPassword); status != http.StatusNoContent {
		t.Errorf("login: got %d %s, want 204", status, body)
	}
}

func TestLogoutEndsTheSession(t *testing.T) {
	t.Parallel()
	api := newAPI(t)
	api.setOwner(ownerEmail, ownerPassword)
	api.login(ownerEmail, ownerPassword)
	stolen := api.sessionCookie()

	if status, body := api.do(http.MethodPost, "/api/logout", ""); status != http.StatusNoContent {
		t.Fatalf("logout: got %d %s, want 204", status, body)
	}

	if status, _ := api.do(http.MethodGet, "/api/me", ""); status != http.StatusUnauthorized {
		t.Errorf("GET /api/me after logout: got %d, want 401", status)
	}
	if api.sessionCookie() != nil {
		t.Error("the browser still has the session cookie")
	}
	api.setCookie(stolen)
	if status, _ := api.do(http.MethodGet, "/api/me", ""); status != http.StatusUnauthorized {
		t.Errorf("GET /api/me with the old cookie: got %d, want 401", status)
	}
	if status, _ := api.do(http.MethodPost, "/api/logout", ""); status != http.StatusNoContent {
		t.Errorf("logging out twice: got %d, want 204", status)
	}
}

func TestReplacingTheLoginEndsOldSessions(t *testing.T) {
	t.Parallel()
	api := newAPI(t)
	api.setOwner(ownerEmail, ownerPassword)
	api.login(ownerEmail, ownerPassword)

	api.setOwner(ownerEmail, "a brand new password")

	if status, _ := api.do(http.MethodGet, "/api/me", ""); status != http.StatusUnauthorized {
		t.Errorf("GET /api/me with the old session: got %d, want 401", status)
	}
	if status, _ := api.login(ownerEmail, ownerPassword); status != http.StatusUnauthorized {
		t.Errorf("login with the old password: got %d, want 401", status)
	}
	if status, _ := api.login(ownerEmail, "a brand new password"); status != http.StatusNoContent {
		t.Errorf("login with the new password: got %d, want 204", status)
	}
}

func TestReplacingTheLoginEndsSessionsStartedMeanwhile(t *testing.T) {
	t.Parallel()
	api := newAPI(t)
	api.setOwner(ownerEmail, ownerPassword)

	var browsers []*testAPI
	var running sync.WaitGroup
	running.Go(func() { api.setOwner(ownerEmail, "a brand new password") })
	for range 12 {
		browser := api.newBrowser()
		browsers = append(browsers, browser)
		running.Go(func() { browser.login(ownerEmail, ownerPassword) })
		time.Sleep(5 * time.Millisecond)
	}
	running.Wait()

	for i, browser := range browsers {
		if status, _ := browser.do(http.MethodGet, "/api/me", ""); status != http.StatusUnauthorized {
			t.Errorf("login %d with the old password still works: got %d, want 401", i, status)
		}
	}
}

func TestSessionExpiresAfter30Days(t *testing.T) {
	t.Parallel()
	now := time.Date(2027, time.January, 1, 9, 0, 0, 0, time.UTC)
	api := newAPI(t, func(c *httpapi.Config) { c.Now = func() time.Time { return now } })
	api.setOwner(ownerEmail, ownerPassword)
	api.login(ownerEmail, ownerPassword)

	now = time.Date(2027, time.January, 31, 8, 59, 0, 0, time.UTC)
	if status, _ := api.do(http.MethodGet, "/api/me", ""); status != http.StatusOK {
		t.Errorf("a minute before 30 days: got %d, want 200", status)
	}
	now = time.Date(2027, time.January, 31, 9, 0, 0, 0, time.UTC)
	if status, _ := api.do(http.MethodGet, "/api/me", ""); status != http.StatusUnauthorized {
		t.Errorf("after 30 days: got %d, want 401", status)
	}
}

func TestMalformedLoginIsRejected(t *testing.T) {
	t.Parallel()
	api := newAPI(t)
	api.setOwner(ownerEmail, ownerPassword)

	for name, body := range map[string]string{
		"not JSON": `{"email":`,
		"too big":  `{"email":"` + strings.Repeat("a", 100_000) + `"}`,
	} {
		t.Run(name, func(t *testing.T) {
			if status, text := api.do(http.MethodPost, "/api/login", body); status != http.StatusBadRequest {
				t.Errorf("login: got %d %s, want 400", status, text)
			}
		})
	}
}

func TestOtherWebsitesCannotLogTheOwnerOut(t *testing.T) {
	t.Parallel()
	api := newAPI(t)
	api.setOwner(ownerEmail, ownerPassword)
	api.login(ownerEmail, ownerPassword)

	req, err := http.NewRequestWithContext(t.Context(), http.MethodPost, api.url+"/api/logout", nil)
	if err != nil {
		t.Fatalf("create request: %v", err)
	}
	req.Header.Set("Origin", "https://evil.example")
	req.Header.Set("Sec-Fetch-Site", "cross-site")
	res, err := api.client.Do(req)
	if err != nil {
		t.Fatalf("POST /api/logout: %v", err)
	}
	_ = res.Body.Close()

	if res.StatusCode != http.StatusForbidden {
		t.Errorf("logout from another website: got %d, want 403", res.StatusCode)
	}
	if status, _ := api.do(http.MethodGet, "/api/me", ""); status != http.StatusOK {
		t.Errorf("GET /api/me afterwards: got %d, want 200", status)
	}
}

func TestSessionCookieIsHiddenFromScriptsAndPlainHTTP(t *testing.T) {
	t.Parallel()
	for name, test := range map[string]struct {
		allowHTTP  bool
		wantSecure bool
	}{
		"by default":              {allowHTTP: false, wantSecure: true},
		"with plain HTTP allowed": {allowHTTP: true, wantSecure: false},
	} {
		t.Run(name, func(t *testing.T) {
			api := newAPI(t, func(c *httpapi.Config) { c.AllowHTTPCookies = test.allowHTTP })
			api.setOwner(ownerEmail, ownerPassword)

			res, err := api.client.Post(api.url+"/api/login", "application/json",
				strings.NewReader(`{"email":"owner@example.com","password":"correct horse battery"}`))
			if err != nil {
				t.Fatalf("POST /api/login: %v", err)
			}
			_ = res.Body.Close()

			cookies := res.Cookies()
			if len(cookies) != 1 {
				t.Fatalf("got %d cookies, want 1", len(cookies))
			}
			if !cookies[0].HttpOnly || cookies[0].Secure != test.wantSecure {
				t.Errorf("got HttpOnly=%t Secure=%t, want HttpOnly=true Secure=%t",
					cookies[0].HttpOnly, cookies[0].Secure, test.wantSecure)
			}
			if cookies[0].SameSite != http.SameSiteLaxMode || cookies[0].MaxAge != 2_592_000 {
				t.Errorf("got SameSite=%d Max-Age=%d, want Lax and 30 days", cookies[0].SameSite, cookies[0].MaxAge)
			}
		})
	}
}
