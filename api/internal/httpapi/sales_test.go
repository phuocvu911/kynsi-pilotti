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
	api.saveSales("/api/sales/2026-12-29/1", `{"amountCents":4550}`)
	api.wantSales("2026-12-28", `{"sales":[{"workerId":1,"amountCents":10000},{"workerId":2,"amountCents":0}]}`)

	api.saveSales("/api/sales/2026-12-28/1", `{"amountCents":12050}`)
	api.wantSales("2026-12-28", `{"sales":[{"workerId":1,"amountCents":12050},{"workerId":2,"amountCents":0}]}`)
	api.wantSales("2026-12-29", `{"sales":[{"workerId":1,"amountCents":4550}]}`)
}
