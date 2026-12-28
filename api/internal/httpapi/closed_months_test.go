package httpapi_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/httpapi"
)

// at sets the clock.
func at(t *testing.T, now string) func(*httpapi.Config) {
	t.Helper()
	parsed, err := time.Parse(time.RFC3339, now)
	if err != nil {
		t.Fatalf("parse %s: %v", now, err)
	}
	return func(config *httpapi.Config) { config.Now = func() time.Time { return parsed } }
}

func (a *testAPI) wantAnswer(method, path, body string, wantStatus int, want string) {
	a.t.Helper()
	if status, got := a.do(method, path, body); status != wantStatus || got != want {
		a.t.Errorf("%s %s:\n got %d %s\nwant %d %s", method, path, status, got, wantStatus, want)
	}
}

const isClosed = `{"error":"that day is in a closed month"}`

func TestClosedMonthIsReadOnly(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-02-03T10:00:00+02:00"))
	api.addWorker("Minna", "employee")
	api.saveSplit("/api/splits/2027-01-01/1", `{"basisPoints":5000}`)
	api.saveSales("/api/sales/2027-01-31/1", `{"amountCents":10000}`)
	api.wantAnswer(http.MethodGet, "/api/closed-months", "", http.StatusOK, `{"closedThrough":null}`)

	api.wantAnswer(http.MethodPut, "/api/closed-months/2027-01", "", http.StatusNoContent, "")
	api.wantAnswer(http.MethodPut, "/api/closed-months/2027-01", "", http.StatusNoContent, "")
	api.wantAnswer(http.MethodGet, "/api/closed-months", "", http.StatusOK, `{"closedThrough":"2027-01"}`)

	for _, path := range []string{"sales/2027-01-31/1", "sales/2027-01-02/1", "sales/2026-12-31/1"} {
		api.wantAnswer(http.MethodPut, "/api/"+path, `{"amountCents":1}`, http.StatusConflict, isClosed)
	}
	for _, path := range []string{"splits/2027-01-01/1", "splits/2027-01-31/1", "splits/2026-12-01/1", "vat-rates/2024-09-01", "vat-rates/2027-01-31"} {
		api.wantAnswer(http.MethodPut, "/api/"+path, `{"basisPoints":1}`, http.StatusConflict, isClosed)
	}
	for _, path := range []string{"splits/2027-01-01/1", "vat-rates/2024-09-01"} {
		api.wantAnswer(http.MethodDelete, "/api/"+path, "", http.StatusConflict, isClosed)
	}
	api.wantShares("2027-01", `{"shares":[{"workerId":1,"salesCents":10000,"salesWithoutVatCents":7968,"shareCents":3984,"missing":null}]}`)

	api.saveSales("/api/sales/2027-02-01/1", `{"amountCents":10000}`)
	api.saveSplit("/api/splits/2027-02-01/1", `{"basisPoints":6000}`)
	api.saveVATRate("2027-02-01", `{"basisPoints":0}`)
	api.wantStatus(http.MethodDelete, "/api/splits/2027-02-01/1", http.StatusNoContent)
	api.wantStatus(http.MethodDelete, "/api/vat-rates/2027-02-01", http.StatusNoContent)
}

func TestMonthClosesOnlyAfterItIsOverInFinland(t *testing.T) {
	t.Parallel()
	before := newLoggedInAPI(t, at(t, "2027-01-31T21:59:59Z"))
	before.wantAnswer(http.MethodPut, "/api/closed-months/2027-01", "", http.StatusConflict,
		`{"error":"the month is not over yet"}`)
	before.wantAnswer(http.MethodPut, "/api/closed-months/2026-12", "", http.StatusNoContent, "")

	after := newLoggedInAPI(t, at(t, "2027-01-31T22:00:00Z"))
	after.wantAnswer(http.MethodPut, "/api/closed-months/2027-01", "", http.StatusNoContent, "")
}

func TestMonthWithAMissingNumberStaysOpen(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-02-03T10:00:00+02:00"))
	api.addWorker("Minna", "employee")
	api.addWorker("Sofia", "employee")
	api.saveSplit("/api/splits/2027-01-01/1", `{"basisPoints":5000}`)
	api.saveSales("/api/sales/2027-01-04/1", `{"amountCents":10000}`)
	api.saveSales("/api/sales/2027-01-04/2", `{"amountCents":10000}`)

	api.wantAnswer(http.MethodPut, "/api/closed-months/2027-01", "", http.StatusConflict,
		`{"error":"a percentage or VAT rate is missing in the month"}`)
	api.wantAnswer(http.MethodGet, "/api/closed-months", "", http.StatusOK, `{"closedThrough":null}`)
	api.saveSplit("/api/splits/2027-01-01/2", `{"basisPoints":5000}`)
	api.wantAnswer(http.MethodPut, "/api/closed-months/2027-01", "", http.StatusNoContent, "")
}

func TestMonthsWithSalesCloseInOrder(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-02-03T10:00:00+02:00"))
	api.addWorker("Minna", "employee")
	api.saveSplit("/api/splits/2026-01-01/1", `{"basisPoints":5000}`)
	api.saveSales("/api/sales/2026-10-31/1", `{"amountCents":10000}`)
	api.saveSales("/api/sales/2026-11-30/1", `{"amountCents":10000}`)

	const closeFirst = `{"closeFirst":"2026-11","error":"an earlier month with sales is still open"}`
	api.wantStatus(http.MethodPut, "/api/closed-months/2026-10", http.StatusNoContent)
	api.wantAnswer(http.MethodPut, "/api/closed-months/2027-01", "", http.StatusConflict, closeFirst)
	api.wantStatus(http.MethodPut, "/api/closed-months/2026-11", http.StatusNoContent)
	// December had no sales, so it closes together with January.
	api.wantStatus(http.MethodPut, "/api/closed-months/2027-01", http.StatusNoContent)
	api.wantStatus(http.MethodPut, "/api/closed-months/2026-12", http.StatusNoContent)
	api.wantAnswer(http.MethodGet, "/api/closed-months", "", http.StatusOK, `{"closedThrough":"2027-01"}`)

	api.wantStatus(http.MethodPut, "/api/closed-months/2027-13", http.StatusBadRequest)
}

// Otherwise the shares would change after the owner has seen them closed.
func TestClosingWaitsForASaveInProgress(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-02-03T10:00:00+02:00"))
	api.addWorker("Minna", "employee")
	save, err := api.pool.Begin(t.Context())
	if err != nil {
		t.Fatalf("begin: %v", err)
	}
	defer func() { _ = save.Rollback(t.Context()) }()
	if _, err := save.Exec(t.Context(), "INSERT INTO sales VALUES ('2027-01-04', 1, 10000)"); err != nil {
		t.Fatalf("save sales: %v", err)
	}

	status := make(chan int, 1)
	go func() {
		got, _ := api.do(http.MethodPut, "/api/closed-months/2027-01", "")
		status <- got
	}()
	for waiting := false; !waiting; time.Sleep(5 * time.Millisecond) {
		if err := api.pool.QueryRow(t.Context(), `SELECT EXISTS (SELECT FROM pg_stat_activity
			WHERE $1 = ANY (pg_blocking_pids(pid)))`, save.Conn().PgConn().PID()).Scan(&waiting); err != nil {
			t.Fatalf("look for the waiting request: %v", err)
		}
		if len(status) > 0 {
			t.Fatalf("closing did not wait for the save: got %d", <-status)
		}
	}
	if err := save.Commit(t.Context()); err != nil {
		t.Fatalf("commit: %v", err)
	}
	// It has seen the sales, which have no percentage.
	if got := <-status; got != http.StatusConflict {
		t.Errorf("close: got %d, want 409", got)
	}
}
