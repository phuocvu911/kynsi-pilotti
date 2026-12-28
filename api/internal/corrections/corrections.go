// Package corrections changes the sales of closed months, by paying the difference in an open one.
package corrections

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/sales"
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
	ErrDayIsOpen     = errors.New("that day is not in a closed month, so change its sales instead")
	ErrNoPercentage  = errors.New("the employee had no percentage or VAT rate on that day")
	ErrTooMuch       = errors.New("the corrections take back more than was sold that day")
)

// Save stores a correction, replacing an earlier one with the same id. A new one is paid in the
// month after the newest closed month.
func Save(ctx context.Context, pool *pgxpool.Pool, c Correction, day time.Time) error {
	if c.AmountCents == 0 || max(c.AmountCents, -c.AmountCents) > sales.MaxAmountCents {
		return ErrInvalidAmount
	}
	return pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		// Holds back closing a month, so the month it is paid in is still open when it is saved.
		if _, err := tx.Exec(ctx, "LOCK TABLE closed_months IN ROW SHARE MODE"); err != nil {
			return err
		}
		var isEmployee, isClosed, hasRates bool
		var left int64
		var paidMonth *time.Time
		err := tx.QueryRow(ctx, `SELECT
				EXISTS (SELECT FROM workers WHERE id = $1 AND kind = 'employee'),
				COALESCE($2 < next_month, false),
				EXISTS (SELECT FROM splits WHERE worker_id = $1 AND start_date <= $2)
					AND EXISTS (SELECT FROM vat_rates WHERE start_date <= $2),
				$4 + COALESCE((SELECT amount_cents FROM sales WHERE worker_id = $1 AND day = $2), 0)
					+ (SELECT COALESCE(sum(amount_cents), 0)::bigint FROM corrections
						WHERE worker_id = $1 AND sales_day = $2 AND id <> $3),
				next_month
			FROM (SELECT (max(first_day) + interval '1 month')::date AS next_month FROM closed_months) AS closed`,
			c.WorkerID, day, c.ID, c.AmountCents).Scan(&isEmployee, &isClosed, &hasRates, &left, &paidMonth)
		switch {
		case err != nil:
			return err
		case !isEmployee:
			return sales.ErrNoEmployee
		case !isClosed:
			return ErrDayIsOpen
		case !hasRates:
			return ErrNoPercentage
		case left < 0:
			return ErrTooMuch
		}
		_, err = tx.Exec(ctx, `INSERT INTO corrections (id, worker_id, sales_day, amount_cents, paid_month)
			VALUES ($1, $2, $3, $4, $5)
			ON CONFLICT (id) DO UPDATE SET worker_id = excluded.worker_id, sales_day = excluded.sales_day,
				amount_cents = excluded.amount_cents`,
			c.ID, c.WorkerID, day, c.AmountCents, paidMonth)
		return err
	})
}

// Delete removes a correction that has not been paid yet.
func Delete(ctx context.Context, pool *pgxpool.Pool, id string) error {
	tag, err := pool.Exec(ctx, "DELETE FROM corrections WHERE id = $1", id)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNoCorrection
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
