// Package costs keeps what the salon spends.
package costs

import (
	"context"
	"errors"
	"math/big"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/cents"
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

// The bounds of a cost.
const (
	MaxNameLength  = 100
	MaxAmountCents = 10_000_000
	MaxBasisPoints = 10_000
)

// Reasons a change to the costs is refused.
var (
	ErrInvalidName   = errors.New("the name must be 1 to 100 visible characters")
	ErrInvalidAmount = errors.New("the amount must be 1 to 10000000 cents")
	ErrInvalidVAT    = errors.New("the VAT rate must be 0 to 10000 basis points")
	ErrNoCost        = errors.New("there is no such cost")
)

// Save stores a cost, replacing the one with the same id.
func Save(ctx context.Context, pool *pgxpool.Pool, c Cost, day time.Time) error {
	c.Name = strings.TrimSpace(c.Name)
	switch {
	case c.Name == "" || utf8.RuneCountInString(c.Name) > MaxNameLength ||
		strings.ContainsFunc(c.Name, func(r rune) bool { return !unicode.IsPrint(r) }):
		return ErrInvalidName
	case c.AmountCents < 1 || c.AmountCents > MaxAmountCents:
		return ErrInvalidAmount
	case c.VATBasisPoints < 0 || c.VATBasisPoints > MaxBasisPoints:
		return ErrInvalidVAT
	}
	_, err := pool.Exec(ctx, `INSERT INTO costs (id, day, name, amount_cents, vat_basis_points)
		VALUES ($1, $2, $3, $4, $5)
		ON CONFLICT (id) DO UPDATE SET day = excluded.day, name = excluded.name,
			amount_cents = excluded.amount_cents, vat_basis_points = excluded.vat_basis_points`, c.ID, day, c.Name, c.AmountCents, c.VATBasisPoints)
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

// Any reports whether there is a cost in any month.
func Any(ctx context.Context, pool *pgxpool.Pool) (bool, error) {
	var found bool
	err := pool.QueryRow(ctx, "SELECT EXISTS (SELECT FROM costs)").Scan(&found)
	return found, err
}

// Database is a pool or a transaction.
type Database interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
}

// SumWithoutVAT adds up the costs of the month that starts on first, without their VAT.
func SumWithoutVAT(ctx context.Context, db Database, first time.Time) (int64, error) {
	// A failed query is reported by ForEachRow.
	rows, _ := db.Query(ctx, `SELECT vat_basis_points, SUM(amount_cents)::bigint
		FROM costs WHERE day >= $1 AND day < $2 GROUP BY vat_basis_points`, first, first.AddDate(0, 1, 0))
	// Added up exactly and rounded once.
	sum := new(big.Rat)
	var basisPoints, amountCents int64
	_, err := pgx.ForEachRow(rows, []any{&basisPoints, &amountCents}, func() error {
		sum.Add(sum, big.NewRat(amountCents*10000, 10000+basisPoints))
		return nil
	})
	if err != nil {
		return 0, err
	}
	return cents.Round(sum), nil
}
