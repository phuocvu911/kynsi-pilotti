package httpapi_test

import (
	"net/http"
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
		t.Errorf("list: got %d %s, want 200 with both in alphabetical order: %s", status, body, want)
	}
}
