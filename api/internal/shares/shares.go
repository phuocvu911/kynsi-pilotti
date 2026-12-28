// Package shares calculates what the split gives each employee.
package shares

import (
	"context"
	"math/big"
	"time"

	"github.com/jackc/pgx/v5"
)

// Share is one employee's sales and share for a month. An amount is nil when a number it needs is missing.
type Share struct {
	WorkerID   int64 `json:"workerId"`
	SalesCents int64 `json:"salesCents"`
	// CorrectionCents corrects sales of closed months, including VAT. The amounts below include it.
	CorrectionCents      int64    `json:"correctionCents"`
	SalesWithoutVATCents *int64   `json:"salesWithoutVatCents"`
	ShareCents           *int64   `json:"shareCents"`
	Missing              *Missing `json:"missing"`
}

// Missing is a number the owner has to enter before the share can be calculated.
type Missing struct {
	// What is "percentage" or "vatRate".
	What string `json:"what"`
	// Day is the first day with sales but without the number.
	Day string `json:"day"`
}

// sale is one employee's total for a day or a correction to it, with the rates of that day. A rate is nil when there is none.
type sale struct {
	WorkerID     int64
	Day          string
	AmountCents  int64
	IsCorrection bool
	VAT          *int64
	Split        *int64
}

// Database is a pool or a transaction.
type Database interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
}

// ForMonth returns the shares of everyone with sales or corrections in the month that starts on first.
func ForMonth(ctx context.Context, db Database, first time.Time) ([]Share, error) {
	// A failed query is reported by CollectRows.
	rows, _ := db.Query(ctx, `SELECT worker_id, to_char(day, 'YYYY-MM-DD'), amount_cents, is_correction,
			(SELECT basis_points FROM vat_rates WHERE start_date <= day ORDER BY start_date DESC LIMIT 1),
			(SELECT basis_points FROM splits WHERE worker_id = entries.worker_id AND start_date <= day
				ORDER BY start_date DESC LIMIT 1)
		FROM (
			SELECT worker_id, day, amount_cents, false AS is_correction FROM sales WHERE day >= $1 AND day < $2
			UNION ALL
			SELECT worker_id, sales_day, amount_cents, true FROM corrections WHERE paid_month = $1
		) AS entries ORDER BY worker_id, day`, first, first.AddDate(0, 1, 0))
	sales, err := pgx.CollectRows(rows, pgx.RowToStructByPos[sale])
	if err != nil {
		return nil, err
	}

	shares := []Share{}
	for start := 0; start < len(sales); {
		end := start
		for end < len(sales) && sales[end].WorkerID == sales[start].WorkerID {
			end++
		}
		shares = append(shares, forEmployee(sales[start:end]))
		start = end
	}
	return shares, nil
}

// forEmployee adds up one employee's sales in exact fractions and rounds only the results.
func forEmployee(sales []sale) Share {
	result := Share{WorkerID: sales[0].WorkerID}
	withoutVAT, share := new(big.Rat), new(big.Rat)
	var noVAT, noSplit *Missing
	for _, s := range sales {
		if s.IsCorrection {
			result.CorrectionCents += s.AmountCents
		} else {
			result.SalesCents += s.AmountCents
		}
		if s.VAT == nil {
			if noVAT == nil {
				noVAT = &Missing{What: "vatRate", Day: s.Day}
			}
			continue
		}
		net := big.NewRat(s.AmountCents*10000, 10000+*s.VAT)
		withoutVAT.Add(withoutVAT, net)
		if s.Split == nil {
			if noSplit == nil {
				noSplit = &Missing{What: "percentage", Day: s.Day}
			}
			continue
		}
		share.Add(share, new(big.Rat).Mul(net, big.NewRat(*s.Split, 10000)))
	}

	if noVAT != nil {
		result.Missing = noVAT
		return result
	}
	result.SalesWithoutVATCents = round(withoutVAT)
	if noSplit != nil {
		result.Missing = noSplit
		return result
	}
	result.ShareCents = round(share)
	return result
}

// round rounds to whole cents, and half a cent up. The denominator is positive, so Div rounds down
// for negative amounts too.
func round(amount *big.Rat) *int64 {
	twice := new(big.Int).Mul(amount.Num(), big.NewInt(2))
	twice.Add(twice, amount.Denom())
	cents := twice.Div(twice, new(big.Int).Mul(amount.Denom(), big.NewInt(2))).Int64()
	return &cents
}
