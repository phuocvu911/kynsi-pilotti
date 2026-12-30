package httpapi_test

import (
	"encoding/json"
	"net/http"
	"testing"
)

func (a *testAPI) register(email, password string) (int, string) {
	a.t.Helper()
	body, err := json.Marshal(map[string]string{"email": email, "password": password})
	if err != nil {
		a.t.Fatalf("encode registration: %v", err)
	}
	return a.do(http.MethodPost, "/api/register", string(body))
}

func TestRegisteringLogsTheOwnerIn(t *testing.T) {
	t.Parallel()
	api := newAPI(t)

	if status, body := api.register(ownerEmail, ownerPassword); status != http.StatusNoContent {
		t.Fatalf("register: got %d %s, want 204", status, body)
	}

	status, body := api.do(http.MethodGet, "/api/me", "")
	if status != http.StatusOK || body != `{"email":"owner@example.com"}` {
		t.Errorf("GET /api/me: got %d %s, want 200 with the owner's email", status, body)
	}
	if status, body := api.newBrowser().login(ownerEmail, ownerPassword); status != http.StatusNoContent {
		t.Errorf("login in another browser: got %d %s, want 204", status, body)
	}
}
