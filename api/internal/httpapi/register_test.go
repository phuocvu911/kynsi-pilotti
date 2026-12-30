package httpapi_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"sync"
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

func TestRegistrationIsOpenOnlyWhileThereIsNoOwner(t *testing.T) {
	t.Parallel()

	for name, makeOwner := range map[string]func(*testAPI){
		"registered":   func(a *testAPI) { a.register(ownerEmail, ownerPassword) },
		"from outside": func(a *testAPI) { a.setOwner(ownerEmail, ownerPassword) },
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			api := newAPI(t)
			api.wantRegistration(true)

			makeOwner(api)

			api.newBrowser().wantRegistration(false)
		})
	}
}

func (a *testAPI) wantRegistration(open bool) {
	a.t.Helper()
	want := `{"open":` + strconv.FormatBool(open) + `}`
	if status, body := a.do(http.MethodGet, "/api/registration", ""); status != http.StatusOK || body != want {
		a.t.Errorf("GET /api/registration: got %d %s, want 200 %s", status, body, want)
	}
}

func TestSecondRegistrationChangesNothing(t *testing.T) {
	t.Parallel()
	api := newAPI(t)
	api.register(ownerEmail, ownerPassword)

	second := api.newBrowser()
	status, body := second.register("someone@example.com", "another long password")
	if status != http.StatusConflict || strings.Contains(body, ownerEmail) {
		t.Errorf("second registration: got %d %s, want 409 without the owner's email", status, body)
	}
	second.wantStatus(http.MethodGet, "/api/me", http.StatusUnauthorized)

	if status, body := second.login("someone@example.com", "another long password"); status != http.StatusUnauthorized {
		t.Errorf("login with the second details: got %d %s, want 401", status, body)
	}
	if status, body := second.login(ownerEmail, ownerPassword); status != http.StatusNoContent {
		t.Errorf("login with the first details: got %d %s, want 204", status, body)
	}
	// The first browser's login goes on.
	api.wantStatus(http.MethodPost, "/api/refresh", http.StatusNoContent)
}

func TestOnlyOneOfSimultaneousRegistrationsWins(t *testing.T) {
	t.Parallel()
	api := newAPI(t)

	const browsers = 8
	statuses := make([]int, browsers)
	var start, done sync.WaitGroup
	start.Add(1)
	for i := range browsers {
		browser := api.newBrowser()
		done.Go(func() {
			start.Wait()
			statuses[i], _ = browser.register(fmt.Sprintf("owner%d@example.com", i), ownerPassword)
		})
	}
	start.Done()
	done.Wait()

	winner := slices.Index(statuses, http.StatusNoContent)
	if winner < 0 {
		t.Fatalf("got %v, want one 204", statuses)
	}
	for i, status := range statuses {
		if i != winner && status != http.StatusConflict {
			t.Errorf("registration %d: got %d, want 409 (all: %v)", i, status, statuses)
		}
	}
	email := fmt.Sprintf("owner%d@example.com", winner)
	if status, body := api.login(email, ownerPassword); status != http.StatusNoContent {
		t.Errorf("login as the winner: got %d %s, want 204", status, body)
	}
}

func TestInvalidRegistrationIsRefused(t *testing.T) {
	t.Parallel()

	for name, details := range map[string][2]string{
		"empty email":        {"", ownerPassword},
		"no @":               {"owner.example.com", ownerPassword},
		"display name":       {"Anna <anna@example.com>", ownerPassword},
		"in angle brackets":  {"<anna@example.com>", ownerPassword},
		"empty password":     {ownerEmail, ""},
		"11 bytes":           {ownerEmail, strings.Repeat("a", 11)},
		"73 bytes":           {ownerEmail, strings.Repeat("a", 73)},
		"73 bytes, 72 runes": {ownerEmail, strings.Repeat("a", 71) + "ä"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			api := newAPI(t)

			if status, body := api.register(details[0], details[1]); status != http.StatusBadRequest {
				t.Errorf("register: got %d %s, want 400", status, body)
			}

			api.wantRegistration(true)
		})
	}
}

func TestShortestAndLongestPasswordsAreAccepted(t *testing.T) {
	t.Parallel()

	for name, password := range map[string]string{
		"12 bytes":           strings.Repeat("a", 12),
		"12 bytes, 11 runes": strings.Repeat("a", 10) + "ä",
		"72 bytes":           strings.Repeat("a", 72),
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			api := newAPI(t)

			if status, body := api.register(ownerEmail, password); status != http.StatusNoContent {
				t.Fatalf("register: got %d %s, want 204", status, body)
			}

			if status, body := api.newBrowser().login(ownerEmail, password); status != http.StatusNoContent {
				t.Errorf("login: got %d %s, want 204", status, body)
			}
		})
	}
}

func TestMalformedRegistrationIsRejected(t *testing.T) {
	t.Parallel()
	api := newAPI(t)

	for name, body := range map[string]string{
		"not JSON": `{"email":`,
		"too big": `{"email":"owner@example.com","password":"correct horse battery","more":"` +
			strings.Repeat("a", 100_000) + `"}`,
	} {
		t.Run(name, func(t *testing.T) {
			if status, text := api.do(http.MethodPost, "/api/register", body); status != http.StatusBadRequest {
				t.Errorf("register: got %d %s, want 400", status, text)
			}
			api.wantRegistration(true)
		})
	}
}

func TestRegisteredEmailIgnoresCaseAndSpaces(t *testing.T) {
	t.Parallel()
	api := newAPI(t)

	if status, body := api.register(" Owner@Example.com ", ownerPassword); status != http.StatusNoContent {
		t.Fatalf("register: got %d %s, want 204", status, body)
	}

	status, body := api.do(http.MethodGet, "/api/me", "")
	if status != http.StatusOK || body != `{"email":"owner@example.com"}` {
		t.Errorf("GET /api/me: got %d %s, want the email in small letters", status, body)
	}
	if status, body := api.login("owner@EXAMPLE.com", ownerPassword); status != http.StatusNoContent {
		t.Errorf("login: got %d %s, want 204", status, body)
	}
}

func TestOtherWebsitesCannotRegister(t *testing.T) {
	t.Parallel()
	api := newAPI(t)

	req, err := http.NewRequestWithContext(t.Context(), http.MethodPost, api.url+"/api/register",
		strings.NewReader(`{"email":"owner@example.com","password":"correct horse battery"}`))
	if err != nil {
		t.Fatalf("create request: %v", err)
	}
	req.Header.Set("Origin", "https://evil.example")
	req.Header.Set("Sec-Fetch-Site", "cross-site")
	res, err := api.client.Do(req)
	if err != nil {
		t.Fatalf("POST /api/register: %v", err)
	}
	_ = res.Body.Close()

	if res.StatusCode != http.StatusForbidden {
		t.Errorf("register from another website: got %d, want 403", res.StatusCode)
	}
	api.wantRegistration(true)
}
