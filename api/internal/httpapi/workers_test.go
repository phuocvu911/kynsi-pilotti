package httpapi_test

import (
	"net/http"
	"strings"
	"testing"
)

func TestOwnerAddsAndListsWorkers(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)

	if status, body := api.do(http.MethodGet, "/api/workers", ""); status != http.StatusOK || body != `{"workers":[]}` {
		t.Fatalf("list before adding: got %d %s, want 200 and an empty list", status, body)
	}

	status, body := api.do(http.MethodPost, "/api/workers", `{"name":" Minna ","kind":"employee"}`)
	if want := `{"id":1,"name":"Minna","kind":"employee"}`; status != http.StatusCreated || body != want {
		t.Fatalf("add an employee: got %d %s, want 201 %s", status, body, want)
	}
	status, body = api.do(http.MethodPost, "/api/workers", `{"name":"anh","kind":"chair_renter"}`)
	if want := `{"id":2,"name":"anh","kind":"chair_renter"}`; status != http.StatusCreated || body != want {
		t.Fatalf("add a chair renter: got %d %s, want 201 %s", status, body, want)
	}

	status, body = api.do(http.MethodGet, "/api/workers", "")
	want := `{"workers":[{"id":2,"name":"anh","kind":"chair_renter"},{"id":1,"name":"Minna","kind":"employee"}]}`
	if status != http.StatusOK || body != want {
		t.Errorf("list: got %d %s, want 200 with both: %s", status, body, want)
	}
}

func TestWorkersAreListedInFinnishAlphabeticalOrder(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	for _, name := range []string{"Äiti", "Zoe", "anh", "Minna"} {
		if status, body := api.do(http.MethodPost, "/api/workers", `{"name":"`+name+`","kind":"employee"}`); status != http.StatusCreated {
			t.Fatalf("add %s: got %d %s, want 201", name, status, body)
		}
	}

	_, body := api.do(http.MethodGet, "/api/workers", "")
	want := `{"workers":[{"id":3,"name":"anh","kind":"employee"},{"id":4,"name":"Minna","kind":"employee"},` +
		`{"id":2,"name":"Zoe","kind":"employee"},{"id":1,"name":"Äiti","kind":"employee"}]}`
	if body != want {
		t.Errorf("list: got %s, want %s", body, want)
	}
}

func TestInvalidWorkerIsRefused(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)

	for name, body := range map[string]string{
		"not JSON":          `name=Minna`,
		"no name":           `{"kind":"employee"}`,
		"blank name":        `{"name":"  ","kind":"employee"}`,
		"101-letter name":   `{"name":"` + strings.Repeat("ä", 101) + `","kind":"employee"}`,
		"control character": `{"name":"Min\u0000na","kind":"employee"}`,
		"invisible name":    `{"name":"\u200b","kind":"employee"}`,
		"no kind":           `{"name":"Minna"}`,
		"unknown kind":      `{"name":"Minna","kind":"manager"}`,
	} {
		t.Run(name, func(t *testing.T) {
			if status, answer := api.do(http.MethodPost, "/api/workers", body); status != http.StatusBadRequest {
				t.Errorf("add: got %d %s, want 400", status, answer)
			}
		})
	}
	if _, body := api.do(http.MethodGet, "/api/workers", ""); body != `{"workers":[]}` {
		t.Errorf("list afterwards: got %s, want nobody saved", body)
	}
}

func TestSecondWorkerWithTheSameNameIsRefused(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	if status, body := api.do(http.MethodPost, "/api/workers", `{"name":"Äiti","kind":"employee"}`); status != http.StatusCreated {
		t.Fatalf("add the first: got %d %s, want 201", status, body)
	}

	for _, name := range []string{"Äiti", "äiti"} {
		status, body := api.do(http.MethodPost, "/api/workers", `{"name":"`+name+`","kind":"chair_renter"}`)
		if status != http.StatusConflict || body != `{"error":"there is already a worker with that name"}` {
			t.Errorf("add %s again: got %d %s, want 409", name, status, body)
		}
	}
	if _, body := api.do(http.MethodGet, "/api/workers", ""); body != `{"workers":[{"id":1,"name":"Äiti","kind":"employee"}]}` {
		t.Errorf("list afterwards: got %s, want only the first", body)
	}
}
