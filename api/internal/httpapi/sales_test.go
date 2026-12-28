package httpapi_test

import (
	"net/http"
	"testing"
)

func (a *testAPI) addWorker(name, kind string) {
	a.t.Helper()
	if status, body := a.do(http.MethodPost, "/api/workers", `{"name":"`+name+`","kind":"`+kind+`"}`); status != http.StatusCreated {
		a.t.Fatalf("add %s: got %d %s, want 201", name, status, body)
	}
}

func (a *testAPI) saveSales(path, body string) {
	a.t.Helper()
	if status, answer := a.do(http.MethodPut, path, body); status != http.StatusNoContent {
		a.t.Fatalf("PUT %s: got %d %s, want 204", path, status, answer)
	}
}

func (a *testAPI) wantSales(day, want string) {
	a.t.Helper()
	if status, body := a.do(http.MethodGet, "/api/sales/"+day, ""); status != http.StatusOK || body != want {
		a.t.Errorf("sales on %s: got %d %s, want 200 %s", day, status, body, want)
	}
}

func TestOwnerSavesAndCorrectsADaysSales(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Minna", "employee")
	api.addWorker("Sofia", "employee")
	api.wantSales("2026-12-28", `{"sales":[]}`)

	api.saveSales("/api/sales/2026-12-28/1", `{"amountCents":10000}`)
	api.saveSales("/api/sales/2026-12-28/2", `{"amountCents":0}`)
	api.saveSales("/api/sales/2026-12-29/1", `{"amountCents":10000000}`)
	api.wantSales("2026-12-28", `{"sales":[{"workerId":1,"amountCents":10000},{"workerId":2,"amountCents":0}]}`)

	api.saveSales("/api/sales/2026-12-28/1", `{"amountCents":12050}`)
	api.wantSales("2026-12-28", `{"sales":[{"workerId":1,"amountCents":12050},{"workerId":2,"amountCents":0}]}`)
	api.wantSales("2026-12-29", `{"sales":[{"workerId":1,"amountCents":10000000}]}`)
}

func TestSalesAreSavedOnlyForEmployees(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Anh", "chair_renter")

	for name, workerID := range map[string]string{"chair renter": "1", "unknown worker": "2", "not a number": "Anh"} {
		t.Run(name, func(t *testing.T) {
			status, body := api.do(http.MethodPut, "/api/sales/2026-12-28/"+workerID, `{"amountCents":10000}`)
			if status != http.StatusNotFound || body != `{"error":"there is no such employee"}` {
				t.Errorf("save: got %d %s, want 404", status, body)
			}
		})
	}
	api.wantSales("2026-12-28", `{"sales":[]}`)
}

func TestInvalidSalesAreRefused(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Minna", "employee")

	for name, body := range map[string]string{
		"not JSON":        `amountCents=1`,
		"no amount":       `{}`,
		"negative amount": `{"amountCents":-1}`,
		"part of a cent":  `{"amountCents":0.5}`,
		"over €100,000":   `{"amountCents":10000001}`,
	} {
		t.Run(name, func(t *testing.T) {
			if status, answer := api.do(http.MethodPut, "/api/sales/2026-12-28/1", body); status != http.StatusBadRequest {
				t.Errorf("save: got %d %s, want 400", status, answer)
			}
		})
	}
	api.wantSales("2026-12-28", `{"sales":[]}`)

	for _, day := range []string{"2026-02-30", "28.12.2026"} {
		if status, body := api.do(http.MethodPut, "/api/sales/"+day+"/1", `{"amountCents":1}`); status != http.StatusBadRequest {
			t.Errorf("save on %s: got %d %s, want 400", day, status, body)
		}
		if status, body := api.do(http.MethodGet, "/api/sales/"+day, ""); status != http.StatusBadRequest {
			t.Errorf("list %s: got %d %s, want 400", day, status, body)
		}
	}
}
