// Package splits keeps the percentage of their sales that each employee gets.
package splits

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/workers"
)

// Split is an employee's percentage of their sales without VAT, from a day until their next split.
type Split struct {
	WorkerID int64 `json:"workerId"`
	// From is written as YYYY-MM-DD.
	From string `json:"from"`
	// BasisPoints are hundredths of a percent: 5000 is 50%.
	BasisPoints int64 `json:"basisPoints"`
}

// Reasons a split is refused.
var (
	ErrInvalidPercentage = errors.New("the percentage must be 0 to 10000 basis points")
	ErrNoEmployee        = errors.New("there is no such employee")
	ErrNoSplit           = errors.New("no percentage starts on that day")
)

// Save stores an employee's percentage from a day, replacing one that starts on the same day.
func Save(ctx context.Context, pool *pgxpool.Pool, workerID int64, from time.Time, basisPoints int64) error {
	if basisPoints < 0 || basisPoints > 10000 {
		return ErrInvalidPercentage
	}
	tag, err := pool.Exec(ctx, `INSERT INTO splits (worker_id, start_date, basis_points)
		SELECT id, $2, $3 FROM workers WHERE id = $1 AND kind = 'employee'
			-- A removed employee can still need one for what they sold, so that its month can close.
			AND (last_day IS NULL OR $2 <= last_day)
		-- Waits for a removal in progress, and then sees the last day that it saved.
		FOR SHARE
		ON CONFLICT (worker_id, start_date) DO UPDATE SET basis_points = excluded.basis_points`,
		workerID, from, basisPoints)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNoEmployee
	}
	return err
}

// Delete removes the percentage that starts on a day, so the one before it applies again.
func Delete(ctx context.Context, pool *pgxpool.Pool, workerID int64, from time.Time) error {
	return pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		var isRemoved bool
		// The lock waits for a removal in progress.
		err := tx.QueryRow(ctx, "SELECT last_day IS NOT NULL FROM workers WHERE id = $1 FOR SHARE", workerID).
			Scan(&isRemoved)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if isRemoved {
			return workers.ErrKept
		}
		tag, err := tx.Exec(ctx, "DELETE FROM splits WHERE worker_id = $1 AND start_date = $2", workerID, from)
		if err == nil && tag.RowsAffected() == 0 {
			return ErrNoSplit
		}
		return err
	})
}

// List returns every percentage, with each employee's in the order they start.
func List(ctx context.Context, pool *pgxpool.Pool) ([]Split, error) {
	// A failed query is reported by CollectRows.
	rows, _ := pool.Query(ctx, `SELECT worker_id, to_char(start_date, 'YYYY-MM-DD'), basis_points
		FROM splits ORDER BY worker_id, start_date`)
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Split])
}
