package httpapi_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/httpapi"
)

// serve hands a logged-in request to the API without a network, so that ctx is
// exactly what the API sees. It returns the status.
func (a *testAPI) serve(ctx context.Context, method, path, body string) int {
	a.t.Helper()
	req := httptest.NewRequestWithContext(ctx, method, path, strings.NewReader(body))
	req.AddCookie(a.cookie("access_token"))
	res := httptest.NewRecorder()
	httpapi.New(a.pool, httpapi.Config{JWTSecret: jwtSecret}).ServeHTTP(res, req)
	return res.Code
}

// The app gives up a load when its screen closes or loads again.
//
//nolint:paralleltest // It reads the program's log.
func TestCancelledLoadIsNotAnError(t *testing.T) {
	api := newLoggedInAPI(t)

	t.Run("before the database is asked", func(t *testing.T) {
		log := captureLog(t)
		ctx, cancel := context.WithCancel(t.Context())
		cancel()

		// 500 is the answer to a failed query, so the request got that far.
		if status := api.serve(ctx, http.MethodGet, "/api/workers", ""); status != http.StatusInternalServerError {
			t.Errorf("got %d, want 500", status)
		}
		if logged := log(); strings.Contains(logged, "level=ERROR") {
			t.Errorf("a cancelled load was logged as an error:\n%s", logged)
		}
	})

	t.Run("while the database is answering", func(t *testing.T) {
		log := captureLog(t)
		// A locked table keeps the query waiting.
		tx, err := api.pool.Begin(t.Context())
		if err != nil {
			t.Fatalf("begin: %v", err)
		}
		defer func() { _ = tx.Rollback(context.Background()) }()
		if _, err := tx.Exec(t.Context(), "LOCK TABLE workers"); err != nil {
			t.Fatalf("lock workers: %v", err)
		}

		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		answered := make(chan int, 1)
		go func() { answered <- api.serve(ctx, http.MethodGet, "/api/workers", "") }()

		waiting := false
		for deadline := time.Now().Add(5 * time.Second); !waiting; time.Sleep(5 * time.Millisecond) {
			if time.Now().After(deadline) {
				t.Fatal("the load never waited for the table")
			}
			err := tx.QueryRow(t.Context(),
				"SELECT EXISTS (SELECT FROM pg_locks WHERE relation = 'workers'::regclass AND NOT granted)",
			).Scan(&waiting)
			if err != nil {
				t.Fatalf("read locks: %v", err)
			}
		}
		cancel()

		if status := <-answered; status != http.StatusInternalServerError {
			t.Errorf("got %d, want 500", status)
		}
		if logged := log(); strings.Contains(logged, "level=ERROR") {
			t.Errorf("a cancelled load was logged as an error:\n%s", logged)
		}
	})
}

// The app gives up a change only when the server is too slow, and the change may be lost.
//
//nolint:paralleltest // It reads the program's log.
func TestCancelledChangeIsAnError(t *testing.T) {
	api := newLoggedInAPI(t)
	for _, c := range []struct{ method, path, body string }{
		{http.MethodPost, "/api/workers", `{"name":"Testi Tekija","kind":"employee"}`},
		{http.MethodPut, "/api/workers/1", `{"name":"Testi Tekija"}`},
		{http.MethodDelete, "/api/inventory/00000000-0000-4000-8000-000000000001", ""},
	} {
		t.Run(c.method, func(t *testing.T) {
			log := captureLog(t)
			ctx, cancel := context.WithCancel(t.Context())
			cancel()

			if status := api.serve(ctx, c.method, c.path, c.body); status != http.StatusInternalServerError {
				t.Errorf("got %d, want 500", status)
			}
			if logged := log(); !strings.Contains(logged, `level=ERROR msg="request failed" method=`+c.method) {
				t.Errorf("a cancelled change was not logged, log:\n%s", logged)
			}
		})
	}
}

//nolint:paralleltest // It reads the program's log.
func TestFailedLoadIsAnError(t *testing.T) {
	api := newLoggedInAPI(t)
	log := captureLog(t)
	closed, err := pgxpool.NewWithConfig(t.Context(), api.pool.Config())
	if err != nil {
		t.Fatalf("create pool: %v", err)
	}
	closed.Close()
	broken := *api
	broken.pool = closed

	if status := broken.serve(t.Context(), http.MethodGet, "/api/workers", ""); status != http.StatusInternalServerError {
		t.Errorf("got %d, want 500", status)
	}
	if logged := log(); !strings.Contains(logged, `level=ERROR msg="request failed" method=GET`) {
		t.Errorf("a failed load was not logged, log:\n%s", logged)
	}
}
