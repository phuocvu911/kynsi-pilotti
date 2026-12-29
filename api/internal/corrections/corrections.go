// Package corrections changes the sales of closed months, by paying the difference in an open one.
package corrections

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/sales"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/workers"
)

// Correction adds an amount to what an employee sold on a day in a closed month.
type Correction struct {
	// ID is a UUID that the app makes.
	ID       string `json:"id"`
	WorkerID int64  `json:"workerId"`
	// Day is the day of the sales, written as YYYY-MM-DD.
	Day string `json:"day"`
	// AmountCents includes VAT. It is negative when too much was entered.
	AmountCents int64 `json:"amountCents"`
}

// Reasons a correction is refused.
var (
	ErrInvalidAmount = errors.New("the amount must be -10000000 to 10000000 cents, and not 0")
	ErrNoCorrection  = errors.New("there is no such correction")
	ErrIDUsed        = errors.New("another correction has that id")
	ErrDayIsOpen     = errors.New("that day is not in a closed month, so change its sales instead")
	ErrNoPercentage  = errors.New("the employee had no percentage or VAT rate on that day")
	ErrTooMuch       = errors.New("the corrections take back more than was sold that day")
)

// Save stores a correction, to be paid in the month after the newest closed month. Saving the same
// one again changes nothing, even after it has been paid.
func Save(ctx context.Context, pool *pgxpool.Pool, c Correction, day time.Time) error {
	if c.AmountCents == 0 || c.AmountCents < -sales.MaxAmountCents || c.AmountCents > sales.MaxAmountCents {
		return ErrInvalidAmount
	}
	return pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		if err := takeTurn(ctx, tx); err != nil {
			return err
		}
		var isSame bool
		err := tx.QueryRow(ctx, `SELECT worker_id = $2 AND sales_day = $3 AND amount_cents = $4
			FROM corrections WHERE id = $1`, c.ID, c.WorkerID, day, c.AmountCents).Scan(&isSame)
		switch {
		case err == nil && isSame:
			return nil
		case err == nil:
			return ErrIDUsed
		case !errors.Is(err, pgx.ErrNoRows):
			return err
		}

		var isEmployee, isClosed, hasRates bool
		var paidMonth *time.Time
		err = tx.QueryRow(ctx, `SELECT
				EXISTS (SELECT FROM workers WHERE id = $1 AND kind = 'employee'
					AND (last_day IS NULL OR $2 <= last_day)
					-- Waits for a removal in progress, and then sees the last day that it saved.
					FOR SHARE),
				COALESCE($2 < next_month, false),
				EXISTS (SELECT FROM splits WHERE worker_id = $1 AND start_date <= $2)
					AND EXISTS (SELECT FROM vat_rates WHERE start_date <= $2),
				next_month
			FROM (SELECT (max(first_day) + interval '1 month')::date AS next_month FROM closed_months) AS closed`,
			c.WorkerID, day).Scan(&isEmployee, &isClosed, &hasRates, &paidMonth)
		switch {
		case err != nil:
			return err
		case !isEmployee:
			return sales.ErrNoEmployee
		case !isClosed:
			return ErrDayIsOpen
		case !hasRates:
			return ErrNoPercentage
		}
		if _, err := tx.Exec(ctx, `INSERT INTO corrections (id, worker_id, sales_day, amount_cents, paid_month)
			VALUES ($1, $2, $3, $4, $5)`, c.ID, c.WorkerID, day, c.AmountCents, paidMonth); err != nil {
			return err
		}
		return checkLimit(ctx, tx, c.WorkerID, day)
	})
}

// Delete removes a correction that has not been paid yet.
func Delete(ctx context.Context, pool *pgxpool.Pool, id string) error {
	return pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		if err := takeTurn(ctx, tx); err != nil {
			return err
		}
		var isRemoved bool
		// The lock waits for a removal in progress.
		err := tx.QueryRow(ctx, `SELECT w.last_day IS NOT NULL FROM corrections AS c
			JOIN workers AS w ON w.id = c.worker_id WHERE c.id = $1 FOR SHARE OF w`, id).Scan(&isRemoved)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if isRemoved {
			return workers.ErrKept
		}
		var workerID int64
		var day time.Time
		err = tx.QueryRow(ctx, "DELETE FROM corrections WHERE id = $1 RETURNING worker_id, sales_day", id).
			Scan(&workerID, &day)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNoCorrection
		}
		if err != nil {
			return err
		}
		return checkLimit(ctx, tx, workerID, day)
	})
}

// takeTurn waits for other changes to corrections and for a month being closed, and holds back
// later ones. Saving sales can go on.
func takeTurn(ctx context.Context, tx pgx.Tx) error {
	_, err := tx.Exec(ctx, "LOCK TABLE closed_months IN SHARE ROW EXCLUSIVE MODE")
	return err
}

// checkLimit refuses the change just made if an employee's day is left with less than nothing sold.
func checkLimit(ctx context.Context, tx pgx.Tx, workerID int64, day time.Time) error {
	var isBelowZero bool
	err := tx.QueryRow(ctx, `SELECT COALESCE(sum(amount_cents), 0) < 0 FROM (
			SELECT amount_cents FROM sales WHERE worker_id = $1 AND day = $2
			UNION ALL
			SELECT amount_cents FROM corrections WHERE worker_id = $1 AND sales_day = $2
		) AS entries`, workerID, day).Scan(&isBelowZero)
	if err == nil && isBelowZero {
		return ErrTooMuch
	}
	return err
}

// List returns the corrections paid in the month that starts on first.
func List(ctx context.Context, pool *pgxpool.Pool, first time.Time) ([]Correction, error) {
	// A failed query is reported by CollectRows.
	rows, _ := pool.Query(ctx, `SELECT id::text, worker_id, to_char(sales_day, 'YYYY-MM-DD'), amount_cents
		FROM corrections WHERE paid_month = $1 ORDER BY sales_day, worker_id, id`, first)
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Correction])
}
