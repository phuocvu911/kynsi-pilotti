package httpapi_test

import (
	"net/http"
	"strings"
	"testing"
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
		{http.MethodGet, "/api/splits"},
		{http.MethodPut, "/api/splits/2027-01-01/1"},
		{http.MethodDelete, "/api/splits/2027-01-01/1"},
		{http.MethodGet, "/api/shares/2027-01"},
		{http.MethodGet, "/api/vat-rates"},
		{http.MethodGet, "/api/vat/2027-01"},
		{http.MethodGet, "/api/closed-months"},
		{http.MethodGet, "/api/profit/2027-01"},
		{http.MethodGet, "/api/invoices"},
		{http.MethodPost, "/api/invoices"},
		{http.MethodGet, "/api/invoices/1001/pdf"},
		{http.MethodPost, "/api/invoices/1001/credit"},
		{http.MethodGet, "/api/business"},
		{http.MethodPut, "/api/business"},
		{http.MethodGet, "/api/renters"},
		{http.MethodPut, "/api/renters/1"},
		{http.MethodGet, "/api/corrections/2027-01"},
		{http.MethodPut, "/api/corrections/0b0e8a5c-5d0f-4c8e-9a51-0d6f0c0a0001"},
		{http.MethodDelete, "/api/corrections/0b0e8a5c-5d0f-4c8e-9a51-0d6f0c0a0001"},
		{http.MethodGet, "/api/costs/2027-01"},
		{http.MethodPut, "/api/costs/0b0e8a5c-5d0f-4c8e-9a51-0d6f0c0b0001"},
		{http.MethodDelete, "/api/costs/0b0e8a5c-5d0f-4c8e-9a51-0d6f0c0b0001"},
		{http.MethodPost, "/api/receipt-scans"},
		{http.MethodPut, "/api/closed-months/2027-01"},
		{http.MethodPut, "/api/vat-rates/2027-01-01"},
		{http.MethodDelete, "/api/vat-rates/2027-01-01"},
		{http.MethodGet, "/api/employer-cost-rates"},
		{http.MethodPut, "/api/employer-cost-rates/2027-01-01"},
		{http.MethodDelete, "/api/employer-cost-rates/2027-01-01"},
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
