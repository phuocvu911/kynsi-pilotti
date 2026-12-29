// Package invoices bills chair renters for a month's rent.
package invoices

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/billing"
)

// Invoice is a rent invoice, or a credit note that cancels one.
type Invoice struct {
	Number   int64
	WorkerID int64
	// Month is the first day of the month that the rent is for.
	Month time.Time
	// Credits is the invoice that this credit note cancels, or nil on an invoice.
	Credits *int64
	// CreditedBy is the credit note that cancels this invoice, if there is one.
	CreditedBy *int64
	IssuedOn   time.Time
	// DueOn is nil on a credit note.
	DueOn *time.Time
	// RentCents is without VAT, and negative on a credit note.
	RentCents int64
	// VATBasisPoints is nil when no VAT is added.
	VATBasisPoints *int64
	VATCents       int64
	Seller         billing.Business
	Buyer          billing.Address
}

// TotalCents is what the renter pays.
func (i Invoice) TotalCents() int64 { return i.RentCents + i.VATCents }

const (
	firstNumber = 1001
	daysToPay   = 14
)

// Reasons an invoice is refused.
var (
	ErrNoInvoice       = errors.New("there is no such invoice")
	ErrBusinessMissing = errors.New("the salon's details are missing")
	ErrRenterMissing   = errors.New("the renter's details are missing")
	ErrVATRateMissing  = errors.New("there is no VAT rate for that month")
	ErrTooEarly        = errors.New("rent can be billed at most one month ahead")
	ErrIsCreditNote    = errors.New("a credit note can't be credited")
)

// Create bills a chair renter for the month that starts on month. If the month is billed already,
// it returns that invoice and false. today is the day in Finland.
func Create(ctx context.Context, pool *pgxpool.Pool, workerID int64, month, today time.Time) (Invoice, bool, error) {
	if month.After(today.AddDate(0, 0, 1-today.Day()).AddDate(0, 1, 0)) {
		return Invoice{}, false, ErrTooEarly
	}
	return save(ctx, pool, func(tx pgx.Tx) (Invoice, bool, error) {
		existing, err := one(ctx, tx, `worker_id = $1 AND month = $2 AND credits IS NULL
			AND NOT EXISTS (SELECT FROM invoices AS notes WHERE notes.credits = invoices.number)`, workerID, month)
		if !errors.Is(err, ErrNoInvoice) {
			return existing, false, err
		}

		due := today.AddDate(0, 0, daysToPay)
		invoice := Invoice{WorkerID: workerID, Month: month, IssuedOn: today, DueOn: &due}
		var hasBusiness, hasRenter, chargesVAT bool
		var rate *int64
		seller, buyer := &invoice.Seller, &invoice.Buyer
		// The tax office counts rent as supplied on the last day it is for, so that day's VAT rate applies.
		err = tx.QueryRow(ctx, `SELECT business.name IS NOT NULL, renters.name IS NOT NULL,
				COALESCE(business.name, ''), COALESCE(business.business_id, ''), COALESCE(business.street, ''),
				COALESCE(business.postal_code, ''), COALESCE(business.city, ''), COALESCE(iban, ''),
				COALESCE(renters.name, ''), COALESCE(renters.business_id, ''), COALESCE(renters.street, ''),
				COALESCE(renters.postal_code, ''), COALESCE(renters.city, ''),
				COALESCE(rent_cents, 0), COALESCE(charges_vat, false),
				(SELECT basis_points FROM vat_rates WHERE start_date <= $2 ORDER BY start_date DESC LIMIT 1)
			FROM workers LEFT JOIN renters ON worker_id = id LEFT JOIN business ON true
			WHERE id = $1 AND kind = 'chair_renter'
				-- A removed renter pays for the months up to the one of their last day.
				AND (last_day IS NULL OR $3 <= last_day)
			-- Waits for a removal in progress, and then sees the last day that it saved.
			FOR SHARE OF workers`, workerID, lastDay(month), month).
			Scan(&hasBusiness, &hasRenter,
				&seller.Name, &seller.BusinessID, &seller.Street, &seller.PostalCode, &seller.City, &seller.IBAN,
				&buyer.Name, &buyer.BusinessID, &buyer.Street, &buyer.PostalCode, &buyer.City,
				&invoice.RentCents, &chargesVAT, &rate)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
			return Invoice{}, false, billing.ErrNoRenter
		case err != nil:
			return Invoice{}, false, err
		case !hasBusiness:
			return Invoice{}, false, ErrBusinessMissing
		case !hasRenter:
			return Invoice{}, false, ErrRenterMissing
		case chargesVAT && rate == nil:
			return Invoice{}, false, ErrVATRateMissing
		}
		if chargesVAT {
			invoice.VATBasisPoints = rate
			// Rounded to whole cents, and half a cent up.
			invoice.VATCents = (invoice.RentCents**rate + 5000) / 10000
		}
		return invoice, true, nil
	})
}

// Credit cancels an invoice with a credit note. If it is cancelled already, it returns that note and false.
func Credit(ctx context.Context, pool *pgxpool.Pool, number int64, today time.Time) (Invoice, bool, error) {
	return save(ctx, pool, func(tx pgx.Tx) (Invoice, bool, error) {
		original, err := one(ctx, tx, "number = $1", number)
		switch {
		case err != nil:
			return Invoice{}, false, err
		case original.Credits != nil:
			return Invoice{}, false, ErrIsCreditNote
		case original.CreditedBy != nil:
			note, err := one(ctx, tx, "number = $1", *original.CreditedBy)
			return note, false, err
		}
		note := original
		note.Credits, note.IssuedOn, note.DueOn = &number, today, nil
		note.RentCents, note.VATCents = -original.RentCents, -original.VATCents
		return note, true, nil
	})
}

// save numbers and stores the invoice that prepare returns with true. Invoices are made one at a
// time, so that no number is used twice or left out.
func save(ctx context.Context, pool *pgxpool.Pool, prepare func(pgx.Tx) (Invoice, bool, error)) (Invoice, bool, error) {
	var invoice Invoice
	var isNew bool
	err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "LOCK TABLE invoices IN SHARE ROW EXCLUSIVE MODE"); err != nil {
			return err
		}
		var err error
		if invoice, isNew, err = prepare(tx); err != nil || !isNew {
			return err
		}
		i := invoice
		return tx.QueryRow(ctx, `INSERT INTO invoices (number, worker_id, month, credits, issued_on, due_on,
				rent_cents, vat_basis_points, vat_cents,
				seller_name, seller_business_id, seller_street, seller_postal_code, seller_city, seller_iban,
				buyer_name, buyer_business_id, buyer_street, buyer_postal_code, buyer_city)
			SELECT COALESCE(max(number) + 1, $1),
				$2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20
			FROM invoices RETURNING number`,
			firstNumber, i.WorkerID, i.Month, i.Credits, i.IssuedOn, i.DueOn,
			i.RentCents, i.VATBasisPoints, i.VATCents,
			i.Seller.Name, i.Seller.BusinessID, i.Seller.Street, i.Seller.PostalCode, i.Seller.City, i.Seller.IBAN,
			i.Buyer.Name, i.Buyer.BusinessID, i.Buyer.Street, i.Buyer.PostalCode, i.Buyer.City).
			Scan(&invoice.Number)
	})
	return invoice, isNew, err
}

// Get returns one invoice or credit note.
func Get(ctx context.Context, pool *pgxpool.Pool, number int64) (Invoice, error) {
	return one(ctx, pool, "number = $1", number)
}

// List returns every invoice and credit note, the newest first.
func List(ctx context.Context, pool *pgxpool.Pool) ([]Invoice, error) {
	return find(ctx, pool, "true")
}

// ForWorker returns every invoice and credit note of a worker, the newest first.
func ForWorker(ctx context.Context, tx pgx.Tx, workerID int64) ([]Invoice, error) {
	return find(ctx, tx, "worker_id = $1", workerID)
}

// querier is a pool or a transaction.
type querier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
}

func one(ctx context.Context, db querier, where string, args ...any) (Invoice, error) {
	list, err := find(ctx, db, where, args...)
	if err == nil && len(list) == 0 {
		err = ErrNoInvoice
	}
	if err != nil {
		return Invoice{}, err
	}
	return list[0], nil
}

// find returns the invoices that match a condition, which must not hold anything from a request.
func find(ctx context.Context, db querier, where string, args ...any) ([]Invoice, error) {
	// A failed query is reported by CollectRows.
	rows, _ := db.Query(ctx, `SELECT number, worker_id, month, credits,
			(SELECT notes.number FROM invoices AS notes WHERE notes.credits = invoices.number),
			issued_on, due_on, rent_cents, vat_basis_points, vat_cents,
			seller_name, seller_business_id, seller_street, seller_postal_code, seller_city, seller_iban,
			buyer_name, buyer_business_id, buyer_street, buyer_postal_code, buyer_city
		FROM invoices WHERE `+where+` ORDER BY invoices.number DESC`, args...)
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (Invoice, error) {
		var i Invoice
		err := row.Scan(&i.Number, &i.WorkerID, &i.Month, &i.Credits, &i.CreditedBy,
			&i.IssuedOn, &i.DueOn, &i.RentCents, &i.VATBasisPoints, &i.VATCents,
			&i.Seller.Name, &i.Seller.BusinessID, &i.Seller.Street, &i.Seller.PostalCode, &i.Seller.City, &i.Seller.IBAN,
			&i.Buyer.Name, &i.Buyer.BusinessID, &i.Buyer.Street, &i.Buyer.PostalCode, &i.Buyer.City)
		return i, err
	})
}

func lastDay(month time.Time) time.Time { return month.AddDate(0, 1, -1) }
