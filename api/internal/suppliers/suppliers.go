// Package suppliers keeps the shops that the salon orders from.
package suppliers

import (
	"context"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Supplier is a shop that the salon orders from.
type Supplier struct {
	// ID is a UUID that the app makes.
	ID   string `json:"id"`
	Name string `json:"name"`
	// LeadTimeDays is the days from placing an order to getting it.
	LeadTimeDays int `json:"leadTimeDays"`
	// FreeShippingCents is the order from which shipping is free, with VAT. It is nil when it never is.
	FreeShippingCents *int64 `json:"freeShippingCents"`
	ShippingFeeCents  int64  `json:"shippingFeeCents"`
	// TermsCheckedOn is the day the owner checked the terms above, written as YYYY-MM-DD.
	TermsCheckedOn string `json:"termsCheckedOn"`
}

// Save stores a supplier, replacing the one with the same id.
func Save(ctx context.Context, pool *pgxpool.Pool, s Supplier, checkedOn time.Time) error {
	s.Name = strings.TrimSpace(s.Name)
	_, err := pool.Exec(ctx, `INSERT INTO suppliers
		(id, name, lead_time_days, free_shipping_cents, shipping_fee_cents, terms_checked_on)
		VALUES ($1, $2, $3, $4, $5, $6)
		ON CONFLICT (id) DO UPDATE SET name = excluded.name, lead_time_days = excluded.lead_time_days,
			free_shipping_cents = excluded.free_shipping_cents, shipping_fee_cents = excluded.shipping_fee_cents,
			terms_checked_on = excluded.terms_checked_on`,
		s.ID, s.Name, s.LeadTimeDays, s.FreeShippingCents, s.ShippingFeeCents, checkedOn)
	return err
}

// List returns every supplier by name.
func List(ctx context.Context, pool *pgxpool.Pool) ([]Supplier, error) {
	// A failed query is reported by CollectRows.
	rows, _ := pool.Query(ctx, `SELECT id::text, name, lead_time_days, free_shipping_cents,
		shipping_fee_cents, to_char(terms_checked_on, 'YYYY-MM-DD')
		FROM suppliers ORDER BY name, id`)
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Supplier])
}
