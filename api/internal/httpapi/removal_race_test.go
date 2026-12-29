package httpapi_test

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestSaleSentDuringARemovalIsRefused(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-02-03T10:00:00+02:00"))
	api.addWorker("Minna", "employee")

	removal, sale := api.duringRemoval("corrections", "2027-02-01",
		"/api/sales/2027-02-02/1", `{"amountCents":100}`)

	if removal != http.StatusNoContent || sale != http.StatusNotFound {
		t.Errorf("got %d for the removal and %d for the sale, want 204 and 404", removal, sale)
	}
}

func TestCorrectionSentDuringARemovalIsRefused(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-02-03T10:00:00+02:00"))
	api.addWorker("Minna", "employee")
	api.saveSplit("/api/splits/2027-01-01/1", `{"basisPoints":5000}`)
	api.wantStatusFor(http.MethodPut, "/api/closed-months/2027-01", closing(), http.StatusNoContent)

	removal, correction := api.duringRemoval("sales", "2027-01-10",
		"/api/corrections/"+minnasCorrection, `{"workerId":1,"day":"2027-01-20","amountCents":100}`)

	if removal != http.StatusNoContent || correction != http.StatusNotFound {
		t.Errorf("got %d for the removal and %d for the correction, want 204 and 404", removal, correction)
	}
}

func TestPercentageSentDuringARemovalIsRefused(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-02-03T10:00:00+02:00"))
	api.addWorker("Minna", "employee")

	removal, split := api.duringRemoval("sales", "2027-01-10",
		"/api/splits/2027-02-01/1", `{"basisPoints":5000}`)

	if removal != http.StatusNoContent || split != http.StatusNotFound {
		t.Errorf("got %d for the removal and %d for the percentage, want 204 and 404", removal, split)
	}
}

func TestInvoiceSentDuringARemovalIsRefused(t *testing.T) {
	t.Parallel()
	api := newAPIWithRenters(t)

	removal, invoice := api.duringRemovalOf("sales", "2026-12-31",
		http.MethodPost, "/api/invoices", `{"workerId":1,"month":"2027-01"}`)

	if removal != http.StatusNoContent || invoice != http.StatusNotFound {
		t.Errorf("got %d for the removal and %d for the invoice, want 204 and 404", removal, invoice)
	}
}

// duringRemoval sends a PUT while worker 1 is being removed, and returns both statuses. The removal
// is held where it looks for their latest sale, by locking a table that it reads there and that the
// other request does not need before it has read the worker.
func (a *testAPI) duringRemoval(locked, lastDay, path, body string) (removal, other int) {
	a.t.Helper()
	return a.duringRemovalOf(locked, lastDay, http.MethodPut, path, body)
}

// duringRemovalOf is duringRemoval for a request of any method.
func (a *testAPI) duringRemovalOf(locked, lastDay, method, path, body string) (removal, other int) {
	a.t.Helper()
	tx, err := a.pool.Begin(a.t.Context())
	if err != nil {
		a.t.Fatalf("begin: %v", err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(a.t.Context(), "LOCK TABLE "+locked+" IN ACCESS EXCLUSIVE MODE"); err != nil {
		a.t.Fatalf("lock %s: %v", locked, err)
	}

	send := func(method, path, body string) <-chan int {
		answer := make(chan int, 1)
		go func() {
			req, err := http.NewRequestWithContext(a.t.Context(), method, a.url+path, strings.NewReader(body))
			if err != nil {
				answer <- 0
				return
			}
			res, err := a.client.Do(req)
			if err != nil {
				answer <- 0
				return
			}
			_ = res.Body.Close()
			answer <- res.StatusCode
		}()
		return answer
	}
	// Waits until that many requests wait for a lock, or the newest one has its answer already.
	waitFor := func(waiting int, answer <-chan int) {
		for deadline := time.Now().Add(10 * time.Second); len(answer) == 0; time.Sleep(10 * time.Millisecond) {
			var got int
			if err := a.pool.QueryRow(a.t.Context(), `SELECT count(DISTINCT pid) FROM pg_locks
				JOIN pg_stat_activity USING (pid)
				WHERE relation = 'workers'::regclass AND wait_event_type = 'Lock'`).Scan(&got); err != nil {
				a.t.Fatalf("look for waiting requests: %v", err)
			}
			if got >= waiting {
				return
			}
			if time.Now().After(deadline) {
				a.t.Fatalf("got %d waiting requests, want %d", got, waiting)
			}
		}
	}

	removing := send(http.MethodPut, "/api/workers/1/last-day", `{"lastDay":"`+lastDay+`"}`)
	waitFor(1, removing)
	sending := send(method, path, body)
	waitFor(2, sending)
	if err := tx.Rollback(a.t.Context()); err != nil {
		a.t.Fatalf("unlock %s: %v", locked, err)
	}
	return <-removing, <-sending
}
