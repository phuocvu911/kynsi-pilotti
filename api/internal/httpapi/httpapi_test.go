package httpapi_test

import (
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/httpapi"
)

func TestHealthzReportsOKWhenDatabaseAnswers(t *testing.T) {
	t.Parallel()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Fatal("TEST_DATABASE_URL is not set; point it at a PostgreSQL test database (see api/README.md)")
	}

	status, body := getHealthz(t, url)

	if status != http.StatusOK || body != `{"status":"ok"}` {
		t.Errorf("got %d %s, want 200 {\"status\":\"ok\"}", status, body)
	}
}

func TestHealthzReportsUnavailableWhenDatabaseIsUnreachable(t *testing.T) {
	t.Parallel()
	// Nothing listens on port 1, so every connection is refused.
	status, body := getHealthz(t, "postgres://kynsi@127.0.0.1:1/kynsi_test?sslmode=disable")

	if status != http.StatusServiceUnavailable || body != `{"status":"unavailable"}` {
		t.Errorf("got %d %s, want 503 {\"status\":\"unavailable\"}", status, body)
	}
}

func getHealthz(t *testing.T, databaseURL string) (int, string) {
	t.Helper()
	pool, err := pgxpool.New(t.Context(), databaseURL)
	if err != nil {
		t.Fatalf("create pool: %v", err)
	}
	t.Cleanup(pool.Close)

	server := httptest.NewServer(httpapi.New(pool, httpapi.Config{}))
	t.Cleanup(server.Close)

	res, err := server.Client().Get(server.URL + "/healthz")
	if err != nil {
		t.Fatalf("GET /healthz: %v", err)
	}
	defer func() { _ = res.Body.Close() }()
	body, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatalf("read body: %v", err)
	}
	return res.StatusCode, strings.TrimSpace(string(body))
}
