// Package sales keeps each employee's total for each day.
package sales

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Total is what one employee sold in a day, including VAT.
type Total struct {
	WorkerID    int64 `json:"workerId"`
	AmountCents int64 `json:"amountCents"`
}

// Save stores an employee's total for a day, replacing an earlier one.
func Save(ctx context.Context, pool *pgxpool.Pool, day time.Time, total Total) error {
	_, err := pool.Exec(ctx, `INSERT INTO sales (day, worker_id, amount_cents) VALUES ($1, $2, $3)
		ON CONFLICT (day, worker_id) DO UPDATE SET amount_cents = excluded.amount_cents`,
		day, total.WorkerID, total.AmountCents)
	return err
}

// List returns the totals saved for a day.
func List(ctx context.Context, pool *pgxpool.Pool, day time.Time) ([]Total, error) {
	// A failed query is reported by CollectRows.
	rows, _ := pool.Query(ctx, "SELECT worker_id, amount_cents FROM sales WHERE day = $1 ORDER BY worker_id", day)
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Total])
}
