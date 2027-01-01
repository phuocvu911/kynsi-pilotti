// Package suppliers keeps the shops that the salon orders from.
package suppliers

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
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

// The bounds of a supplier, as the migration has them.
const (
	maxNameLength   = 100
	maxLeadTimeDays = 365
	maxCents        = 10_000_000
)

// Reasons a change to the suppliers is refused.
var (
	ErrInvalidName         = errors.New("the name must be 1 to 100 visible characters")
	ErrInvalidLeadTime     = errors.New("the lead time must be 0 to 365 days")
	ErrInvalidShippingFee  = errors.New("the shipping fee must be 0 to 10000000 cents")
	ErrInvalidFreeShipping = errors.New("the free shipping limit must be 1 to 10000000 cents, or empty")
	ErrInvalidCheckedOn    = errors.New("the terms must be checked on a day from 2000-01-01 to today")
	ErrNameTaken           = errors.New("there is already a supplier with that name")
	ErrNoSupplier          = errors.New("there is no such supplier")
	ErrInUse               = errors.New("an item is still ordered from this supplier")
)

var firstDay = time.Date(2000, time.January, 1, 0, 0, 0, 0, time.UTC)

// Save stores a supplier, replacing the one with the same id. The terms were checked on checkedOn,
// which can't be after today.
func Save(ctx context.Context, pool *pgxpool.Pool, s Supplier, checkedOn, today time.Time) error {
	s.Name = strings.TrimSpace(s.Name)
	switch {
	case s.Name == "" || utf8.RuneCountInString(s.Name) > maxNameLength ||
		strings.ContainsFunc(s.Name, func(r rune) bool { return !unicode.IsPrint(r) }):
		return ErrInvalidName
	case s.LeadTimeDays < 0 || s.LeadTimeDays > maxLeadTimeDays:
		return ErrInvalidLeadTime
	case s.ShippingFeeCents < 0 || s.ShippingFeeCents > maxCents:
		return ErrInvalidShippingFee
	case s.FreeShippingCents != nil && (*s.FreeShippingCents < 1 || *s.FreeShippingCents > maxCents):
		return ErrInvalidFreeShipping
	case checkedOn.Before(firstDay) || checkedOn.After(today):
		return ErrInvalidCheckedOn
	}
	store := func() error {
		_, err := pool.Exec(ctx, `INSERT INTO suppliers
		(id, name, lead_time_days, free_shipping_cents, shipping_fee_cents, terms_checked_on)
		VALUES ($1, $2, $3, $4, $5, $6)
		ON CONFLICT (id) DO UPDATE SET name = excluded.name, lead_time_days = excluded.lead_time_days,
			free_shipping_cents = excluded.free_shipping_cents, shipping_fee_cents = excluded.shipping_fee_cents,
			terms_checked_on = excluded.terms_checked_on`,
			s.ID, s.Name, s.LeadTimeDays, s.FreeShippingCents, s.ShippingFeeCents, checkedOn)
		return err
	}
	err := store()
	if isNameTaken(err) {
		// The name's index can also stop the same supplier sent twice at once. By now the other
		// request has stored it, so a second try replaces it.
		err = store()
	}
	if isNameTaken(err) {
		return ErrNameTaken
	}
	return err
}

func isNameTaken(err error) bool {
	pgErr, ok := errors.AsType[*pgconn.PgError](err)
	return ok && pgErr.ConstraintName == "suppliers_name"
}

// List returns every supplier by name.
func List(ctx context.Context, pool *pgxpool.Pool) ([]Supplier, error) {
	// A failed query is reported by CollectRows.
	rows, _ := pool.Query(ctx, `SELECT id::text, name, lead_time_days, free_shipping_cents,
		shipping_fee_cents, to_char(terms_checked_on, 'YYYY-MM-DD')
		FROM suppliers ORDER BY name, id`)
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Supplier])
}

// Any reports whether there is a supplier.
func Any(ctx context.Context, pool *pgxpool.Pool) (bool, error) {
	var found bool
	err := pool.QueryRow(ctx, "SELECT EXISTS (SELECT FROM suppliers)").Scan(&found)
	return found, err
}

// Delete removes a supplier that no item has.
func Delete(ctx context.Context, pool *pgxpool.Pool, id string) error {
	tag, err := pool.Exec(ctx, "DELETE FROM suppliers WHERE id = $1", id)
	// The database looks for the items, so one saved at the same moment is not missed.
	if pgErr, ok := errors.AsType[*pgconn.PgError](err); ok && pgErr.ConstraintName == "inventory_supplier_id_fkey" {
		return ErrInUse
	}
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNoSupplier
	}
	return err
}
