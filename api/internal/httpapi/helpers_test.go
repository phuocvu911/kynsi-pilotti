package httpapi_test

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/db"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/httpapi"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/owner"
)

var jwtSecret = []byte("only-for-tests-and-32-bytes-long")

// testAPI is a running server with its own empty database schema and one browser.
type testAPI struct {
	t         *testing.T
	pool      *pgxpool.Pool
	url       string
	transport http.RoundTripper
	client    *http.Client
}

func newAPI(t *testing.T, options ...func(*httpapi.Config)) *testAPI {
	t.Helper()
	pool := newDatabase(t)
	config := httpapi.Config{JWTSecret: jwtSecret}
	for _, option := range options {
		option(&config)
	}
	server := httptest.NewTLSServer(httpapi.New(pool, config))
	t.Cleanup(server.Close)
	first := &testAPI{t: t, pool: pool, url: server.URL, transport: server.Client().Transport}
	return first.newBrowser()
}

// newLoggedInAPI is newAPI with the owner already logged in.
func newLoggedInAPI(t *testing.T, options ...func(*httpapi.Config)) *testAPI {
	t.Helper()
	api := newAPI(t, options...)
	api.setOwner(ownerEmail, ownerPassword)
	if status, body := api.login(ownerEmail, ownerPassword); status != http.StatusNoContent {
		t.Fatalf("login: got %d %s, want 204", status, body)
	}
	return api
}

// newLoggedInAPISharing is another server on the same database, at a later time.
func newLoggedInAPISharing(t *testing.T, other *testAPI, now string) *testAPI {
	t.Helper()
	config := httpapi.Config{JWTSecret: jwtSecret}
	at(t, now)(&config)
	server := httptest.NewTLSServer(httpapi.New(other.pool, config))
	t.Cleanup(server.Close)
	api := (&testAPI{t: t, pool: other.pool, url: server.URL, transport: server.Client().Transport}).newBrowser()
	if status, body := api.login(ownerEmail, ownerPassword); status != http.StatusNoContent {
		t.Fatalf("login: got %d %s, want 204", status, body)
	}
	return api
}

// newBrowser returns the same server seen from another browser, without a login.
func (a *testAPI) newBrowser() *testAPI {
	a.t.Helper()
	jar, err := cookiejar.New(nil)
	if err != nil {
		a.t.Fatalf("create cookie jar: %v", err)
	}
	other := *a
	other.client = &http.Client{Transport: a.transport, Jar: jar}
	return &other
}

func newDatabase(t *testing.T) *pgxpool.Pool {
	t.Helper()
	databaseURL := os.Getenv("TEST_DATABASE_URL")
	if databaseURL == "" {
		t.Fatal("TEST_DATABASE_URL is not set; point it at a PostgreSQL test database (see api/README.md)")
	}
	config, err := pgxpool.ParseConfig(databaseURL)
	if err != nil {
		t.Fatalf("parse TEST_DATABASE_URL: %v", err)
	}
	schema := "test_" + strings.ToLower(rand.Text())
	config.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(t.Context(), config)
	if err != nil {
		t.Fatalf("create pool: %v", err)
	}
	t.Cleanup(pool.Close)

	name := pgx.Identifier{schema}.Sanitize()
	if _, err := pool.Exec(t.Context(), "CREATE SCHEMA "+name); err != nil {
		t.Fatalf("create schema: %v", err)
	}
	t.Cleanup(func() {
		if _, err := pool.Exec(context.Background(), "DROP SCHEMA "+name+" CASCADE"); err != nil {
			t.Errorf("drop schema: %v", err)
		}
	})
	if err := db.Migrate(t.Context(), pool); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	return pool
}

func (a *testAPI) setOwner(email, password string) {
	a.t.Helper()
	if err := owner.Set(a.t.Context(), a.pool, email, password); err != nil {
		a.t.Fatalf("set owner: %v", err)
	}
}

func (a *testAPI) login(email, password string) (int, string) {
	a.t.Helper()
	body, err := json.Marshal(map[string]string{"email": email, "password": password})
	if err != nil {
		a.t.Fatalf("encode login: %v", err)
	}
	return a.do(http.MethodPost, "/api/login", string(body))
}

func (a *testAPI) do(method, path, body string) (int, string) {
	a.t.Helper()
	req, err := http.NewRequestWithContext(a.t.Context(), method, a.url+path, strings.NewReader(body))
	if err != nil {
		a.t.Fatalf("create request: %v", err)
	}
	res, err := a.client.Do(req)
	if err != nil {
		a.t.Fatalf("%s %s: %v", method, path, err)
	}
	defer func() { _ = res.Body.Close() }()
	text, err := io.ReadAll(res.Body)
	if err != nil {
		a.t.Fatalf("read body: %v", err)
	}
	return res.StatusCode, strings.TrimSpace(string(text))
}

func (a *testAPI) cookie(name string) *http.Cookie {
	for _, cookie := range a.client.Jar.Cookies(a.parsedURL()) {
		if cookie.Name == name {
			return cookie
		}
	}
	return nil
}

func (a *testAPI) wantStatus(method, path string, want int) {
	a.t.Helper()
	if status, body := a.do(method, path, ""); status != want {
		a.t.Errorf("%s %s: got %d %s, want %d", method, path, status, body, want)
	}
}

func (a *testAPI) setCookie(cookie *http.Cookie) {
	a.client.Jar.SetCookies(a.parsedURL(), []*http.Cookie{{Name: cookie.Name, Value: cookie.Value, Path: "/api"}})
}

func (a *testAPI) parsedURL() *url.URL {
	a.t.Helper()
	parsed, err := url.Parse(a.url + "/api/")
	if err != nil {
		a.t.Fatalf("parse server URL: %v", err)
	}
	return parsed
}
