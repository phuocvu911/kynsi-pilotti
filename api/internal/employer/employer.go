// Package employer keeps what the employer pays on top of the employees' pay.
package employer

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Rate is the employer costs as a part of pay, from a day until the next rate.
type Rate struct {
	// From is written as YYYY-MM-DD.
	From string `json:"from"`
	// BasisPoints are hundredths of a percent: 2000 is 20%.
	BasisPoints int64 `json:"basisPoints"`
}

// Reasons a rate is refused.
var (
	ErrInvalidRate = errors.New("the employer cost rate must be 0 to 10000 basis points")
	ErrNoRate      = errors.New("no employer cost rate starts on that day")
)

// Save stores the rate from a day, replacing one that starts on the same day. A closed month doesn't
// refuse it, because the rate changes only the profit estimate, not what was paid.
func Save(ctx context.Context, pool *pgxpool.Pool, from time.Time, basisPoints int64) error {
	if basisPoints < 0 || basisPoints > 10000 {
		return ErrInvalidRate
	}
	_, err := pool.Exec(ctx, `INSERT INTO employer_cost_rates (start_date, basis_points) VALUES ($1, $2)
		ON CONFLICT (start_date) DO UPDATE SET basis_points = excluded.basis_points`, from, basisPoints)
	return err
}

// Delete removes the rate that starts on a day, so the one before it applies again.
func Delete(ctx context.Context, pool *pgxpool.Pool, from time.Time) error {
	tag, err := pool.Exec(ctx, "DELETE FROM employer_cost_rates WHERE start_date = $1", from)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNoRate
	}
	return err
}

// List returns every rate in the order they start.
func List(ctx context.Context, pool *pgxpool.Pool) ([]Rate, error) {
	// A failed query is reported by CollectRows.
	rows, _ := pool.Query(ctx, "SELECT to_char(start_date, 'YYYY-MM-DD'), basis_points FROM employer_cost_rates ORDER BY start_date")
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Rate])
}

// Database is a pool or a transaction.
type Database interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// RateOn returns the basis points that apply on a day, or nil when no rate has started by then.
func RateOn(ctx context.Context, db Database, day time.Time) (*int64, error) {
	var basisPoints *int64
	err := db.QueryRow(ctx, `SELECT (SELECT basis_points FROM employer_cost_rates
		WHERE start_date <= $1 ORDER BY start_date DESC LIMIT 1)`, day).Scan(&basisPoints)
	return basisPoints, err
}
