// Package billing keeps what rent invoices say about the salon and its chair renters.
package billing

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/text/unicode/norm"
)

// Address is who and where an invoice comes from or goes to.
type Address struct {
	Name string `json:"name"`
	// BusinessID is a Finnish Y-tunnus.
	BusinessID string `json:"businessId"`
	Street     string `json:"street"`
	PostalCode string `json:"postalCode"`
	City       string `json:"city"`
}

// Business is the salon.
type Business struct {
	Address
	// IBAN is the account that rent is paid to, without spaces.
	IBAN string `json:"iban"`
}

// Renter is a chair renter's details. Their BusinessID can be empty.
type Renter struct {
	Address
	// RentCents is for one month, without VAT.
	RentCents int64 `json:"rentCents"`
	// ChargesVAT says whether VAT is added to the rent.
	ChargesVAT bool `json:"chargesVat"`
}

// WorkerRenter is a chair renter, with nil Details until the owner enters them.
type WorkerRenter struct {
	WorkerID int64   `json:"workerId"`
	Details  *Renter `json:"details"`
}

const (
	maxLength    = 100
	maxRentCents = 10_000_000
)

// ErrNoRenter means that no chair renter has the id.
var ErrNoRenter = errors.New("there is no such chair renter")

// FieldError says which field was refused, by its JSON name.
type FieldError struct{ Field, Reason string }

func (e *FieldError) Error() string { return e.Reason }

// SaveBusiness stores the salon's details, replacing earlier ones.
func SaveBusiness(ctx context.Context, pool *pgxpool.Pool, b Business) error {
	if err := b.clean(); err != nil {
		return err
	}
	if b.BusinessID == "" {
		return errBusinessID
	}
	b.IBAN = strings.ToUpper(strings.Join(strings.Fields(b.IBAN), ""))
	if !isIBAN(b.IBAN) {
		return &FieldError{"iban", "that is not a valid IBAN"}
	}
	_, err := pool.Exec(ctx, `INSERT INTO business (name, business_id, street, postal_code, city, iban)
		VALUES ($1, $2, $3, $4, $5, $6)
		ON CONFLICT (only_row) DO UPDATE SET name = excluded.name, business_id = excluded.business_id,
			street = excluded.street, postal_code = excluded.postal_code, city = excluded.city, iban = excluded.iban`,
		b.Name, b.BusinessID, b.Street, b.PostalCode, b.City, b.IBAN)
	return err
}

// GetBusiness returns the salon's details, or nil until the owner enters them.
func GetBusiness(ctx context.Context, pool *pgxpool.Pool) (*Business, error) {
	var b Business
	err := pool.QueryRow(ctx, "SELECT name, business_id, street, postal_code, city, iban FROM business").
		Scan(&b.Name, &b.BusinessID, &b.Street, &b.PostalCode, &b.City, &b.IBAN)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return &b, err
}

// SaveRenter stores a chair renter's details, replacing earlier ones.
func SaveRenter(ctx context.Context, pool *pgxpool.Pool, workerID int64, r Renter) error {
	if err := r.clean(); err != nil {
		return err
	}
	if r.RentCents <= 0 || r.RentCents > maxRentCents {
		return &FieldError{"rentCents", "the rent must be 1 to 10000000 cents"}
	}
	tag, err := pool.Exec(ctx, `INSERT INTO renters
			(worker_id, name, business_id, street, postal_code, city, rent_cents, charges_vat)
		SELECT id, $2, $3, $4, $5, $6, $7, $8 FROM workers WHERE id = $1 AND kind = 'chair_renter'
		ON CONFLICT (worker_id) DO UPDATE SET name = excluded.name, business_id = excluded.business_id,
			street = excluded.street, postal_code = excluded.postal_code, city = excluded.city,
			rent_cents = excluded.rent_cents, charges_vat = excluded.charges_vat`,
		workerID, r.Name, r.BusinessID, r.Street, r.PostalCode, r.City, r.RentCents, r.ChargesVAT)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNoRenter
	}
	return err
}

// GetRenter returns a worker's details for rent invoices, or nil when none were entered.
func GetRenter(ctx context.Context, tx pgx.Tx, workerID int64) (*Renter, error) {
	var r Renter
	err := tx.QueryRow(ctx, `SELECT name, business_id, street, postal_code, city, rent_cents, charges_vat
		FROM renters WHERE worker_id = $1`, workerID).
		Scan(&r.Name, &r.BusinessID, &r.Street, &r.PostalCode, &r.City, &r.RentCents, &r.ChargesVAT)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return &r, err
}

// ListRenters returns every chair renter in alphabetical order.
func ListRenters(ctx context.Context, pool *pgxpool.Pool) ([]WorkerRenter, error) {
	// A failed query is reported by CollectRows.
	rows, _ := pool.Query(ctx, `SELECT workers.id, renters.worker_id IS NOT NULL,
			COALESCE(renters.name, ''), COALESCE(business_id, ''), COALESCE(street, ''),
			COALESCE(postal_code, ''), COALESCE(city, ''), COALESCE(rent_cents, 0), COALESCE(charges_vat, false)
		FROM workers LEFT JOIN renters ON worker_id = workers.id
		WHERE kind = 'chair_renter' ORDER BY lower(workers.name)`)
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (WorkerRenter, error) {
		var worker WorkerRenter
		var hasDetails bool
		var r Renter
		err := row.Scan(&worker.WorkerID, &hasDetails, &r.Name, &r.BusinessID, &r.Street,
			&r.PostalCode, &r.City, &r.RentCents, &r.ChargesVAT)
		if hasDetails {
			worker.Details = &r
		}
		return worker, err
	})
}

var (
	errBusinessID     = &FieldError{"businessId", "that is not a valid business ID, such as 1234567-1"}
	postalCodePattern = regexp.MustCompile(`^[0-9]{5}$`)
	businessIDPattern = regexp.MustCompile(`^[0-9]{7}-[0-9]$`)
	ibanPattern       = regexp.MustCompile(`^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$`)
)

// clean removes spaces around each field, and refuses what can't be right. An empty business ID passes.
func (a *Address) clean() error {
	for _, field := range []struct {
		name  string
		value *string
	}{{"name", &a.Name}, {"street", &a.Street}, {"city", &a.City}} {
		// One way to write each letter, and normal spaces also in pasted text.
		*field.value = strings.Join(strings.Fields(norm.NFC.String(*field.value)), " ")
		if *field.value == "" || utf8.RuneCountInString(*field.value) > maxLength ||
			strings.ContainsFunc(*field.value, isUnwritable) ||
			!strings.ContainsFunc(*field.value, func(r rune) bool { return unicode.IsLetter(r) || unicode.IsDigit(r) }) {
			return &FieldError{field.name, "write the " + field.name + " with Latin letters, in 1 to 100 characters"}
		}
	}
	a.PostalCode = strings.TrimSpace(a.PostalCode)
	if !postalCodePattern.MatchString(a.PostalCode) {
		return &FieldError{"postalCode", "the postal code must be 5 digits"}
	}
	a.BusinessID = strings.TrimSpace(a.BusinessID)
	if a.BusinessID != "" && !isBusinessID(a.BusinessID) {
		return errBusinessID
	}
	return nil
}

// isUnwritable reports whether the invoice's font may not have the character. Finnish and Vietnamese
// names only need the Latin letters, which are below U+0250 and from U+1E00 to U+1EFF.
func isUnwritable(r rune) bool {
	isLatin := r < 0x0250 || r >= 0x1E00 && r <= 0x1EFF
	isDashOrQuote := r >= 0x2010 && r <= 0x201F
	return !unicode.IsPrint(r) || !isLatin && !isDashOrQuote
}

// isBusinessID checks the last digit, which catches typing mistakes.
func isBusinessID(id string) bool {
	if !businessIDPattern.MatchString(id) || id == "0000000-0" {
		return false
	}
	sum := 0
	for i, weight := range []int{7, 9, 10, 5, 8, 4, 2} {
		sum += weight * int(id[i]-'0')
	}
	check := int(id[8] - '0')
	// 11 minus a remainder of 1 is not a digit, so those numbers are never given out.
	return sum%11 == 0 && check == 0 || sum%11 > 1 && check == 11-sum%11
}

// isIBAN checks that the account, read as a number with its first four characters last and letters
// as 10 to 35, leaves 1 when divided by 97.
func isIBAN(iban string) bool {
	if !ibanPattern.MatchString(iban) || strings.HasPrefix(iban, "FI") && len(iban) != 18 {
		return false
	}
	remainder := 0
	for _, r := range iban[4:] + iban[:4] {
		if r >= 'A' {
			remainder = (remainder*100 + int(r-'A') + 10) % 97
		} else {
			remainder = (remainder*10 + int(r-'0')) % 97
		}
	}
	return remainder == 1
}
