// Command sample-data fills an empty database with invented demo data, to try the app with.
package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/db"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/sample"
)

func main() {
	if err := run(context.Background()); err != nil {
		fmt.Fprintln(os.Stderr, "sample-data:", err)
		os.Exit(1)
	}
	fmt.Println("Demo data added. Next, create the login with: go run ./cmd/set-owner -email owner@example.com")
}

func run(ctx context.Context) error {
	databaseURL := os.Getenv("DATABASE_URL")
	if databaseURL == "" {
		return errors.New("DATABASE_URL is not set (see api/README.md)")
	}
	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		return fmt.Errorf("parse DATABASE_URL: %w", err)
	}
	defer pool.Close()
	if err := db.Migrate(ctx, pool); err != nil {
		return fmt.Errorf("migrate database: %w", err)
	}
	err = sample.Fill(ctx, pool, time.Now())
	if errors.Is(err, sample.ErrNotLocal) {
		return fmt.Errorf("%w, so nothing was changed. Demo data only goes into a local database, "+
			"such as one on localhost", err)
	}
	if errors.Is(err, sample.ErrNotEmpty) {
		return fmt.Errorf("%w, so nothing was added. Demo data only goes into an empty database: "+
			"create a new one and point DATABASE_URL at it", err)
	}
	if err != nil {
		return fmt.Errorf("add demo data, which is now only partly there, so start again with a new database: %w", err)
	}
	return nil
}
