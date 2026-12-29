// Package sales keeps each employee's total for each day.
package sales

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Total is what one employee sold in a day, including VAT.
type Total struct {
	WorkerID    int64 `json:"workerId"`
	AmountCents int64 `json:"amountCents"`
}

// MaxAmountCents catches typing mistakes. No nail salon sells for €100,000 a day.
const MaxAmountCents = 100_000_00

// Reasons a total is refused.
var (
	ErrInvalidAmount = errors.New("the amount must be 0 to 10000000 cents")
	ErrNoEmployee    = errors.New("there is no such employee")
)

// Save stores an employee's total for a day, replacing an earlier one.
// Chair renters are refused, because their sales are not the salon's.
func Save(ctx context.Context, pool *pgxpool.Pool, day time.Time, total Total) error {
	if total.AmountCents < 0 || total.AmountCents > MaxAmountCents {
		return ErrInvalidAmount
	}
	tag, err := pool.Exec(ctx, `INSERT INTO sales (day, worker_id, amount_cents)
		SELECT $1, id, $3 FROM workers WHERE id = $2 AND kind = 'employee'
			AND (last_day IS NULL OR $1 <= last_day)
		-- Waits for a removal in progress, and then sees the last day that it saved.
		FOR SHARE
		ON CONFLICT (day, worker_id) DO UPDATE SET amount_cents = excluded.amount_cents`,
		day, total.WorkerID, total.AmountCents)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNoEmployee
	}
	return err
}

// List returns the totals saved for a day.
func List(ctx context.Context, pool *pgxpool.Pool, day time.Time) ([]Total, error) {
	// A failed query is reported by CollectRows.
	rows, _ := pool.Query(ctx, "SELECT worker_id, amount_cents FROM sales WHERE day = $1 ORDER BY worker_id", day)
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Total])
}
