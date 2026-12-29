// Package employer keeps what the employer pays on top of the employees' pay.
package employer

import (
	"context"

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

// List returns every rate in the order they start.
func List(ctx context.Context, pool *pgxpool.Pool) ([]Rate, error) {
	// A failed query is reported by CollectRows.
	rows, _ := pool.Query(ctx, "SELECT to_char(start_date, 'YYYY-MM-DD'), basis_points FROM employer_cost_rates ORDER BY start_date")
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Rate])
}
