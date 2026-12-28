package httpapi_test

import (
	"net/http"
	"testing"
	"time"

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
