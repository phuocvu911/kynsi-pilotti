// Package costs keeps what the salon spends.
package costs

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Cost is something the salon paid for.
type Cost struct {
	// ID is a UUID that the app makes.
	ID string `json:"id"`
	// Day is the day on the receipt, written as YYYY-MM-DD.
	Day  string `json:"day"`
	Name string `json:"name"`
	// AmountCents includes VAT.
	AmountCents    int64 `json:"amountCents"`
	VATBasisPoints int   `json:"vatBasisPoints"`
}

// ErrNoCost says that there is no cost with the id.
var ErrNoCost = errors.New("there is no such cost")

// Save stores a cost, replacing the one with the same id.
func Save(ctx context.Context, pool *pgxpool.Pool, c Cost, day time.Time) error {
	_, err := pool.Exec(ctx, `INSERT INTO costs (id, day, name, amount_cents, vat_basis_points)
		VALUES ($1, $2, $3, $4, $5)
		ON CONFLICT (id) DO UPDATE SET day = excluded.day, name = excluded.name,
			amount_cents = excluded.amount_cents, vat_basis_points = excluded.vat_basis_points`, c.ID, day, strings.TrimSpace(c.Name), c.AmountCents, c.VATBasisPoints)
	return err
}

// Delete removes a cost.
func Delete(ctx context.Context, pool *pgxpool.Pool, id string) error {
	tag, err := pool.Exec(ctx, "DELETE FROM costs WHERE id = $1", id)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNoCost
	}
	return err
}

// List returns the costs of the month that starts on first.
func List(ctx context.Context, pool *pgxpool.Pool, first time.Time) ([]Cost, error) {
	// A failed query is reported by CollectRows.
	rows, _ := pool.Query(ctx, `SELECT id::text, to_char(day, 'YYYY-MM-DD'), name, amount_cents, vat_basis_points
		FROM costs WHERE day >= $1 AND day < $2 ORDER BY costs.day, name, id`, first, first.AddDate(0, 1, 0))
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Cost])
}
