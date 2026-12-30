// Command server runs the kynsi-pilotti API.
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/db"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/httpapi"
)

// HS256 needs a key of at least 32 bytes.
const minJWTSecret = 32

func main() {
	if err := run(); err != nil {
		slog.Error("server stopped", "error", err)
		os.Exit(1)
	}
}

func run() error {
	databaseURL := os.Getenv("DATABASE_URL")
	if databaseURL == "" {
		return errors.New("DATABASE_URL is not set; set it to a PostgreSQL connection URL (see api/README.md)")
	}
	jwtSecret := os.Getenv("JWT_SECRET")
	if len(jwtSecret) < minJWTSecret {
		return fmt.Errorf("JWT_SECRET must be at least %d characters long (see api/README.md)", minJWTSecret)
	}
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		return fmt.Errorf("parse DATABASE_URL: %w", err)
	}
	defer pool.Close()
	if err := db.Migrate(ctx, pool); err != nil {
		return fmt.Errorf("migrate database: %w", err)
	}

	config := httpapi.Config{
		JWTSecret:        []byte(jwtSecret),
		AllowHTTPCookies: os.Getenv("ALLOW_HTTP_COOKIES") == "true",
		FeatherlessKey:   strings.TrimSpace(os.Getenv("FEATHERLESS_API_KEY")),
		FeatherlessURL:   strings.TrimSpace(os.Getenv("FEATHERLESS_URL")),
	}
	if config.FeatherlessKey == "" {
		slog.Info("receipt scanning is off: FEATHERLESS_API_KEY is not set")
	}
	server := &http.Server{
		Addr:              net.JoinHostPort("", port),
		Handler:           httpapi.New(pool, config),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	listener, err := net.Listen("tcp", server.Addr)
	if err != nil {
		return err
	}
	serveErr := make(chan error, 1)
	go func() { serveErr <- server.Serve(listener) }()
	slog.Info("listening", "port", port)

	select {
	case err := <-serveErr:
		return err
	case <-ctx.Done():
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	return server.Shutdown(shutdownCtx)
}
