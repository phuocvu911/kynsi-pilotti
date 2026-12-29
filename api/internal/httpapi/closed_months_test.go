package httpapi_test

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/httpapi"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/months"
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

	api.wantAnswer(http.MethodPut, "/api/closed-months/2027-01", closing(3984), http.StatusNoContent, "")
	// Closing it again is fine, also with shares from before a change.
	api.wantAnswer(http.MethodPut, "/api/closed-months/2027-01", closing(), http.StatusNoContent, "")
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
	api.wantShares("2027-01", `{"shares":[{"workerId":1,"salesCents":10000,"correctionCents":0,"salesWithoutVatCents":7968,"shareCents":3984,"missing":null}]}`)

	api.saveSales("/api/sales/2027-02-01/1", `{"amountCents":10000}`)
	api.saveSplit("/api/splits/2027-02-01/1", `{"basisPoints":6000}`)
	api.saveVATRate("2027-02-01", `{"basisPoints":0}`)
	api.wantStatus(http.MethodDelete, "/api/splits/2027-02-01/1", http.StatusNoContent)
	api.wantStatus(http.MethodDelete, "/api/vat-rates/2027-02-01", http.StatusNoContent)
}

func TestMonthClosesOnlyAfterItIsOverInFinland(t *testing.T) {
	t.Parallel()
	before := newLoggedInAPI(t, at(t, "2027-01-31T21:59:59Z"))
	before.wantAnswer(http.MethodPut, "/api/closed-months/2027-01", closing(), http.StatusConflict,
		`{"error":"the month is not over yet"}`)
	before.wantAnswer(http.MethodPut, "/api/closed-months/2026-12", closing(), http.StatusNoContent, "")

	after := newLoggedInAPI(t, at(t, "2027-01-31T22:00:00Z"))
	after.wantAnswer(http.MethodPut, "/api/closed-months/2027-01", closing(), http.StatusNoContent, "")

	// Summer time.
	before = newLoggedInAPI(t, at(t, "2027-07-31T20:59:59Z"))
	before.wantStatusFor(http.MethodPut, "/api/closed-months/2027-07", closing(), http.StatusConflict)
	after = newLoggedInAPI(t, at(t, "2027-07-31T21:00:00Z"))
	after.wantStatusFor(http.MethodPut, "/api/closed-months/2027-07", closing(), http.StatusNoContent)
}

func TestMonthWithAMissingNumberStaysOpen(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-02-03T10:00:00+02:00"))
	api.addWorker("Minna", "employee")
	api.addWorker("Sofia", "employee")
	api.saveSplit("/api/splits/2027-01-01/1", `{"basisPoints":5000}`)
	api.saveSales("/api/sales/2027-01-04/1", `{"amountCents":10000}`)
	api.saveSales("/api/sales/2027-01-04/2", `{"amountCents":10000}`)

	api.wantAnswer(http.MethodPut, "/api/closed-months/2027-01", closing(), http.StatusConflict,
		`{"error":"a percentage or VAT rate is missing in the month"}`)
	api.wantAnswer(http.MethodGet, "/api/closed-months", "", http.StatusOK, `{"closedThrough":null}`)
	api.saveSplit("/api/splits/2027-01-01/2", `{"basisPoints":5000}`)
	api.wantAnswer(http.MethodPut, "/api/closed-months/2027-01", closing(3984, 3984), http.StatusNoContent, "")
}

func TestMonthsWithSalesCloseInOrder(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-02-03T10:00:00+02:00"))
	api.addWorker("Minna", "employee")
	api.saveSplit("/api/splits/2026-01-01/1", `{"basisPoints":5000}`)
	api.saveSales("/api/sales/2026-10-31/1", `{"amountCents":10000}`)
	api.saveSales("/api/sales/2026-11-30/1", `{"amountCents":10000}`)

	api.wantAnswer(http.MethodPut, "/api/closed-months/2027-01", closing(), http.StatusConflict,
		`{"closeFirst":"2026-10","error":"an earlier month with sales is still open"}`)
	api.wantStatusFor(http.MethodPut, "/api/closed-months/2026-10", closing(3984), http.StatusNoContent)
	api.wantAnswer(http.MethodPut, "/api/closed-months/2027-01", closing(), http.StatusConflict,
		`{"closeFirst":"2026-11","error":"an earlier month with sales is still open"}`)
	api.wantStatusFor(http.MethodPut, "/api/closed-months/2026-11", closing(3984), http.StatusNoContent)
	// December had no sales, so it closes together with January.
	api.wantStatusFor(http.MethodPut, "/api/closed-months/2027-01", closing(), http.StatusNoContent)
	api.wantStatusFor(http.MethodPut, "/api/closed-months/2026-12", closing(), http.StatusNoContent)
	api.wantAnswer(http.MethodGet, "/api/closed-months", "", http.StatusOK, `{"closedThrough":"2027-01"}`)

	api.wantStatusFor(http.MethodPut, "/api/closed-months/2027-13", closing(), http.StatusBadRequest)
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

	answers := api.doWaiting(save, http.MethodPut, "/api/closed-months/2027-01", closing())
	if err := save.Commit(t.Context()); err != nil {
		t.Fatalf("commit: %v", err)
	}
	// It has seen the sales, which have no percentage.
	if got := (<-answers).status; got != http.StatusConflict {
		t.Errorf("close: got %d, want 409", got)
	}
}

func TestSaveWaitsForAMonthBeingClosed(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Minna", "employee")
	closing, err := api.pool.Begin(t.Context())
	if err != nil {
		t.Fatalf("begin: %v", err)
	}
	defer func() { _ = closing.Rollback(t.Context()) }()
	for _, query := range []string{
		"LOCK TABLE closed_months IN EXCLUSIVE MODE",
		"INSERT INTO closed_months VALUES ('2027-01-01')",
	} {
		if _, err := closing.Exec(t.Context(), query); err != nil {
			t.Fatalf("close: %v", err)
		}
	}

	answers := api.doWaiting(closing, http.MethodPut, "/api/sales/2027-01-04/1", `{"amountCents":10000}`)
	if err := closing.Commit(t.Context()); err != nil {
		t.Fatalf("commit: %v", err)
	}
	if got := (<-answers).status; got != http.StatusConflict {
		t.Errorf("save: got %d, want 409", got)
	}
}

type answer struct {
	status int
	body   string
}

// doWaiting sends a request, and returns once it waits for other. The channel gets its answer later.
func (a *testAPI) doWaiting(other pgx.Tx, method, path, body string) <-chan answer {
	a.t.Helper()
	answers := make(chan answer, 1)
	go func() {
		status, got := a.do(method, path, body)
		answers <- answer{status, got}
	}()
	for waiting := false; !waiting; time.Sleep(5 * time.Millisecond) {
		if err := a.pool.QueryRow(a.t.Context(), `SELECT EXISTS (SELECT FROM pg_stat_activity
			WHERE $1 = ANY (pg_blocking_pids(pid)))`, other.Conn().PgConn().PID()).Scan(&waiting); err != nil {
			a.t.Fatalf("look for the waiting request: %v", err)
		}
		if len(answers) > 0 {
			a.t.Fatalf("%s %s did not wait: got %d", method, path, (<-answers).status)
		}
	}
	return answers
}

// No request does these things today. The database refuses them for the queries that come later.
func TestDatabaseRefusesEveryChangeToAClosedDay(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Minna", "employee")
	api.saveSplit("/api/splits/2027-01-01/1", `{"basisPoints":5000}`)
	api.saveSplit("/api/splits/2027-02-01/1", `{"basisPoints":6000}`)
	api.saveVATRate("2027-02-01", `{"basisPoints":1000}`)
	api.saveSales("/api/sales/2027-01-04/1", `{"amountCents":10000}`)
	api.saveSales("/api/sales/2027-02-04/1", `{"amountCents":10000}`)
	if _, err := api.pool.Exec(t.Context(), "INSERT INTO closed_months VALUES ('2027-01-01')"); err != nil {
		t.Fatalf("close January: %v", err)
	}

	for _, query := range []string{
		"UPDATE sales SET amount_cents = 1 WHERE day = '2027-01-04'",
		"UPDATE sales SET day = '2027-02-05' WHERE day = '2027-01-04'",
		"UPDATE sales SET day = '2027-01-05' WHERE day = '2027-02-04'",
		"DELETE FROM sales WHERE day = '2027-01-04'",
		"UPDATE splits SET start_date = '2027-02-02' WHERE start_date = '2027-01-01'",
		"UPDATE splits SET start_date = '2027-01-02' WHERE start_date = '2027-02-01'",
		"UPDATE vat_rates SET start_date = '2027-02-02' WHERE start_date = '2024-09-01'",
		"UPDATE vat_rates SET start_date = '2027-01-02' WHERE start_date = '2027-02-01'",
	} {
		_, err := api.pool.Exec(t.Context(), query)
		if !months.IsClosedDay(err) {
			t.Errorf("%s: got %v, want it refused", query, err)
		}
	}
	if _, err := api.pool.Exec(t.Context(), "DELETE FROM sales WHERE day = '2027-02-04'"); err != nil {
		t.Errorf("delete sales of an open month: %v", err)
	}
}

// closing is the body that closes a month with these shares, for workers 1, 2 and so on.
func closing(shareCents ...int64) string {
	seen := []string{}
	for i, cents := range shareCents {
		seen = append(seen, fmt.Sprintf(`{"workerId":%d,"shareCents":%d}`, i+1, cents))
	}
	return `{"shares":[` + strings.Join(seen, ",") + `]}`
}

// Sales may have been saved after the owner saw the shares, and closing can't be undone.
func TestMonthClosesOnlyWithTheSharesTheOwnerSaw(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-02-03T10:00:00+02:00"))
	api.addWorker("Minna", "employee")
	api.addWorker("Sofia", "employee")
	api.saveSplit("/api/splits/2027-01-01/1", `{"basisPoints":5000}`)
	api.saveSplit("/api/splits/2027-01-01/2", `{"basisPoints":5000}`)
	api.saveSales("/api/sales/2027-01-04/1", `{"amountCents":10000}`)
	api.saveSales("/api/sales/2027-01-04/2", `{"amountCents":25100}`)

	for _, seen := range []string{
		closing(3984, 9999),
		closing(3984, 10001),
		// The same total, but the other employee's money.
		closing(10000, 3984),
		closing(13984),
		closing(3984),
		closing(3984, 10000, 0),
		closing(),
		`{"shares":[{"workerId":1,"shareCents":3984},{"workerId":1,"shareCents":3984}]}`,
	} {
		api.wantAnswer(http.MethodPut, "/api/closed-months/2027-01", seen, http.StatusConflict,
			`{"error":"the shares have changed"}`)
	}
	api.wantStatusFor(http.MethodPut, "/api/closed-months/2027-01", "{}", http.StatusBadRequest)
	api.wantAnswer(http.MethodGet, "/api/closed-months", "", http.StatusOK, `{"closedThrough":null}`)
	api.wantStatusFor(http.MethodPut, "/api/closed-months/2027-01", closing(3984, 10000), http.StatusNoContent)
}
