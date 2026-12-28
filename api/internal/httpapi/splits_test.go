package httpapi_test

import (
	"net/http"
	"testing"
)

func (a *testAPI) saveSplit(path, body string) {
	a.t.Helper()
	if status, answer := a.do(http.MethodPut, path, body); status != http.StatusNoContent {
		a.t.Fatalf("PUT %s: got %d %s, want 204", path, status, answer)
	}
}

func (a *testAPI) wantSplits(want string) {
	a.t.Helper()
	if status, body := a.do(http.MethodGet, "/api/splits", ""); status != http.StatusOK || body != want {
		a.t.Errorf("splits: got %d %s, want 200 %s", status, body, want)
	}
}

func TestOwnerChangesAPercentageFromADate(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Minna", "employee")
	api.addWorker("Sofia", "employee")
	api.wantSplits(`{"splits":[]}`)

	api.saveSplit("/api/splits/2027-02-01/1", `{"basisPoints":5550}`)
	api.saveSplit("/api/splits/2027-01-01/2", `{"basisPoints":0}`)
	api.saveSplit("/api/splits/2027-01-01/1", `{"basisPoints":5000}`)
	api.wantSplits(`{"splits":[{"workerId":1,"from":"2027-01-01","basisPoints":5000},` +
		`{"workerId":1,"from":"2027-02-01","basisPoints":5550},{"workerId":2,"from":"2027-01-01","basisPoints":0}]}`)

	api.saveSplit("/api/splits/2027-01-01/1", `{"basisPoints":10000}`)
	api.wantSplits(`{"splits":[{"workerId":1,"from":"2027-01-01","basisPoints":10000},` +
		`{"workerId":1,"from":"2027-02-01","basisPoints":5550},{"workerId":2,"from":"2027-01-01","basisPoints":0}]}`)

	api.wantStatus(http.MethodDelete, "/api/splits/2027-01-01/1", http.StatusNoContent)
	api.wantSplits(`{"splits":[{"workerId":1,"from":"2027-02-01","basisPoints":5550},` +
		`{"workerId":2,"from":"2027-01-01","basisPoints":0}]}`)
}

func TestSplitsAreSavedOnlyForEmployees(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Anh", "chair_renter")

	for name, workerID := range map[string]string{"chair renter": "1", "unknown worker": "2", "not a number": "Anh"} {
		t.Run(name, func(t *testing.T) {
			status, body := api.do(http.MethodPut, "/api/splits/2027-01-01/"+workerID, `{"basisPoints":5000}`)
			if status != http.StatusNotFound || body != `{"error":"there is no such employee"}` {
				t.Errorf("save: got %d %s, want 404", status, body)
			}
			api.wantStatus(http.MethodDelete, "/api/splits/2027-01-01/"+workerID, http.StatusNotFound)
		})
	}
	api.wantSplits(`{"splits":[]}`)
}

func TestInvalidSplitsAreRefused(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Minna", "employee")

	for name, body := range map[string]string{
		"not JSON":              `basisPoints=1`,
		"no percentage":         `{}`,
		"negative":              `{"basisPoints":-1}`,
		"part of a basis point": `{"basisPoints":0.5}`,
		"over 100%":             `{"basisPoints":10001}`,
	} {
		t.Run(name, func(t *testing.T) {
			if status, answer := api.do(http.MethodPut, "/api/splits/2027-01-01/1", body); status != http.StatusBadRequest {
				t.Errorf("save: got %d %s, want 400", status, answer)
			}
		})
	}
	for _, method := range []string{http.MethodPut, http.MethodDelete} {
		if status, body := api.do(method, "/api/splits/2027-02-30/1", `{"basisPoints":1}`); status != http.StatusBadRequest {
			t.Errorf("%s on 30 February: got %d %s, want 400", method, status, body)
		}
	}
	api.wantSplits(`{"splits":[]}`)
}
