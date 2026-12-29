// Package profit estimates what a month leaves the salon. It is an estimate, not bookkeeping.
package profit

import (
	"context"
	"math/big"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/cents"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/costs"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/employer"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/shares"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/vat"
)

// Estimate is a month's profit in whole cents. An amount is nil when a number it needs is missing.
type Estimate struct {
	// SalesCents and RentCents are without VAT.
	SalesCents *int64 `json:"salesCents"`
	RentCents  int64  `json:"rentCents"`
	// PayCents is the sum of the employees' shares, as they are paid.
	PayCents           *int64 `json:"payCents"`
	EmployerCostsCents *int64 `json:"employerCostsCents"`
	CostsCents         int64  `json:"costsCents"`
	ProfitCents        *int64 `json:"profitCents"`
	// Missing is the first number to enter: a VAT rate, a percentage or an employer cost rate.
	Missing *shares.Missing `json:"missing"`
}

// Month estimates the profit of the month that starts on first.
func Month(ctx context.Context, pool *pgxpool.Pool, first time.Time) (Estimate, error) {
	var result Estimate
	// One snapshot, so that a change between the reads can't mix two states.
	options := pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}
	err := pgx.BeginTxFunc(ctx, pool, options, func(tx pgx.Tx) error {
		var err error
		result, err = estimate(ctx, tx, first)
		return err
	})
	return result, err
}

func estimate(ctx context.Context, tx pgx.Tx, first time.Time) (Estimate, error) {
	vatEstimate, err := vat.EstimateMonth(ctx, tx, first)
	if err != nil {
		return Estimate{}, err
	}
	list, err := shares.ForMonth(ctx, tx, first)
	if err != nil {
		return Estimate{}, err
	}
	costsCents, err := costs.SumWithoutVAT(ctx, tx, first)
	if err != nil {
		return Estimate{}, err
	}
	rate, err := employer.RateOn(ctx, tx, first)
	if err != nil {
		return Estimate{}, err
	}

	result := Estimate{RentCents: vatEstimate.RentCents, CostsCents: costsCents}
	if vatEstimate.SalesVATCents != nil {
		result.SalesCents = new(vatEstimate.SalesCents - *vatEstimate.SalesVATCents)
	}
	result.PayCents = totalPay(list)
	if result.PayCents != nil && rate != nil {
		result.EmployerCostsCents = new(cents.Round(big.NewRat(*result.PayCents**rate, 10000)))
	}
	result.Missing = firstMissing(vatEstimate, list, rate, first)
	if result.Missing == nil {
		// The sum of the amounts shown, so that the owner can add them up.
		result.ProfitCents = new(*result.SalesCents + result.RentCents -
			*result.PayCents - *result.EmployerCostsCents - result.CostsCents)
	}
	return result, nil
}

// totalPay adds up the shares, or returns nil when one of them can't be calculated.
func totalPay(list []shares.Share) *int64 {
	var total int64
	for _, share := range list {
		if share.ShareCents == nil {
			return nil
		}
		total += *share.ShareCents
	}
	return &total
}

// firstMissing returns the first number to enter, or nil when the month has them all.
func firstMissing(vatEstimate vat.Estimate, list []shares.Share, rate *int64, first time.Time) *shares.Missing {
	if vatEstimate.NoRateOn != nil {
		return &shares.Missing{What: "vatRate", Day: *vatEstimate.NoRateOn}
	}
	// Every VAT rate is there, so what a share still misses is a percentage.
	var percentage *shares.Missing
	for _, share := range list {
		// The list is by employee, so the earliest day can be anywhere in it.
		if m := share.Missing; m != nil && (percentage == nil || m.Day < percentage.Day) {
			percentage = m
		}
	}
	if percentage != nil {
		return percentage
	}
	if rate == nil {
		return &shares.Missing{What: "employerCostRate", Day: first.Format(time.DateOnly)}
	}
	return nil
}
