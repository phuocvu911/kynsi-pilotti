// Package vat estimates the VAT the salon owes. The rates are rows of vat_rates, which only a migration changes.
package vat

import (
	"context"
	"math/big"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/cents"
)

// Estimate is the VAT the salon owes for a month, before it deducts the VAT on what it bought.
type Estimate struct {
	// SalesCents includes VAT, and the corrections paid in the month.
	SalesCents int64 `json:"salesCents"`
	// SalesVATCents is nil when a day with sales has no VAT rate.
	SalesVATCents *int64 `json:"salesVatCents"`
	// RentCents is the invoiced rent without VAT. Credit notes are taken off.
	RentCents    int64 `json:"rentCents"`
	RentVATCents int64 `json:"rentVatCents"`
	// NoRateOn is the first day with sales but no VAT rate.
	NoRateOn *string `json:"noRateOn"`
}

// Database is a pool or a transaction.
type Database interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// EstimateMonth estimates the VAT for the month that starts on first.
func EstimateMonth(ctx context.Context, db Database, first time.Time) (Estimate, error) {
	var estimate Estimate
	err := db.QueryRow(ctx, `SELECT COALESCE(SUM(rent_cents), 0)::bigint, COALESCE(SUM(vat_cents), 0)::bigint
		FROM invoices WHERE month = $1`, first).Scan(&estimate.RentCents, &estimate.RentVATCents)
	if err != nil {
		return Estimate{}, err
	}

	// A failed query is reported by CollectRows.
	rows, _ := db.Query(ctx, `SELECT rate, SUM(amount_cents)::bigint, to_char(MIN(day), 'YYYY-MM-DD')
		FROM (
			SELECT day, amount_cents FROM sales WHERE day >= $1 AND day < $2
			UNION ALL
			SELECT sales_day, amount_cents FROM corrections WHERE paid_month = $1
		) AS entries (day, amount_cents)
		CROSS JOIN LATERAL (
			SELECT (SELECT basis_points FROM vat_rates WHERE start_date <= day ORDER BY start_date DESC LIMIT 1)
		) AS rates (rate)
		GROUP BY rate`, first, first.AddDate(0, 1, 0))
	totals, err := pgx.CollectRows(rows, pgx.RowToStructByPos[rateTotal])
	if err != nil {
		return Estimate{}, err
	}
	// Added up exactly and rounded once, like the sales without VAT in the shares.
	withoutVAT := new(big.Rat)
	for _, total := range totals {
		estimate.SalesCents += total.AmountCents
		if total.Rate == nil {
			estimate.NoRateOn = &total.FirstDay
			continue
		}
		withoutVAT.Add(withoutVAT, big.NewRat(total.AmountCents*10000, 10000+*total.Rate))
	}
	if estimate.NoRateOn == nil {
		estimate.SalesVATCents = new(estimate.SalesCents - cents.Round(withoutVAT))
	}
	return estimate, nil
}

// rateTotal is what was sold at one VAT rate, including it. Rate is nil for days without one.
type rateTotal struct {
	Rate        *int64
	AmountCents int64
	FirstDay    string
}
