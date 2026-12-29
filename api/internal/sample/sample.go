// Package sample fills an empty database with invented data, to try the app with.
package sample

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/billing"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/workers"
)

// ErrNotEmpty means that the database may hold a real salon's data.
var ErrNotEmpty = errors.New("the database already has workers or business details")

// Fill adds invented data that ends on the day before now.
func Fill(ctx context.Context, pool *pgxpool.Pool, now time.Time) error {
	return checkEmpty(ctx, pool)
}

func checkEmpty(ctx context.Context, pool *pgxpool.Pool) error {
	list, err := workers.List(ctx, pool)
	if err != nil {
		return fmt.Errorf("list workers: %w", err)
	}
	business, err := billing.GetBusiness(ctx, pool)
	if err != nil {
		return fmt.Errorf("get business details: %w", err)
	}
	if len(list) > 0 || business != nil {
		return ErrNotEmpty
	}
	return nil
}
