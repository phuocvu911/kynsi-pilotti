package httpapi_test

import (
	"errors"
	"net/http"
	"testing"
	"time"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/sample"
)

func (a *testAPI) fill(now string) error {
	a.t.Helper()
	parsed, err := time.Parse(time.RFC3339, now)
	if err != nil {
		a.t.Fatalf("parse %s: %v", now, err)
	}
	return sample.Fill(a.t.Context(), a.pool, parsed)
}

// Invented data must never be mixed into a real salon's.
func TestSampleDataIsRefusedWhenTheDatabaseHasAWorker(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-02-10T10:00:00+02:00"))
	api.addWorker("Minna", "employee")

	if err := api.fill("2027-02-10T10:00:00+02:00"); !errors.Is(err, sample.ErrNotEmpty) {
		t.Fatalf("got %v, want ErrNotEmpty", err)
	}
	api.wantAnswer(http.MethodGet, "/api/workers", "", http.StatusOK,
		`{"workers":[{"id":1,"name":"Minna","kind":"employee"}]}`)
	api.wantAnswer(http.MethodGet, "/api/business", "", http.StatusOK, `{"business":null}`)
	api.wantAnswer(http.MethodGet, "/api/splits", "", http.StatusOK, `{"splits":[]}`)
}

func TestSampleDataIsRefusedWhenTheDatabaseHasBusinessDetails(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-02-10T10:00:00+02:00"))
	api.wantStatusFor(http.MethodPut, "/api/business", salon, http.StatusNoContent)

	if err := api.fill("2027-02-10T10:00:00+02:00"); !errors.Is(err, sample.ErrNotEmpty) {
		t.Fatalf("got %v, want ErrNotEmpty", err)
	}
	api.wantAnswer(http.MethodGet, "/api/workers", "", http.StatusOK, `{"workers":[]}`)
	api.wantAnswer(http.MethodGet, "/api/business", "", http.StatusOK, `{"business":`+salon+`}`)
}
