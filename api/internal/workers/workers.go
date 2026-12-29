// Package workers manages the people who do nails at the salon.
package workers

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

// Kind says how a worker is tied to the salon.
type Kind string

// The kinds of worker. The database accepts no others.
const (
	Employee    Kind = "employee"
	ChairRenter Kind = "chair_renter"
)

// Worker is someone who does nails at the salon.
type Worker struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
	Kind Kind   `json:"kind"`
	// LastDay is the last day at the salon of a removed worker, written as YYYY-MM-DD, and
	// otherwise empty.
	LastDay string `json:"lastDay,omitempty"`
}

const maxNameLength = 100

// Reasons a worker is refused.
var (
	ErrInvalidName = errors.New("the name must be 1 to 100 visible characters")
	ErrInvalidKind = errors.New(`the kind must be "employee" or "chair_renter"`)
	ErrNameTaken   = errors.New("there is already a worker with that name")
	ErrNoWorker    = errors.New("there is no such worker")
	ErrInvalidDay  = errors.New("write the last day as YYYY-MM-DD")
	ErrFutureDay   = errors.New("the last day can't be after today")
	ErrKept        = errors.New("they have been removed, so nothing of theirs can be deleted")
)

// SoldLaterError is returned for a last day before one that the worker sold something on.
type SoldLaterError struct {
	// LatestSale is written as YYYY-MM-DD.
	LatestSale string
}

func (e *SoldLaterError) Error() string { return "the last day can't be before their latest sale" }

// InvoicedLaterError is returned for a last day before a month that rent has been invoiced for.
type InvoicedLaterError struct {
	// InvoicedMonth is written as YYYY-MM.
	InvoicedMonth string
}

func (e *InvoicedLaterError) Error() string {
	return "the last day can't be before the month of their latest invoice"
}

// RemovedError is returned for a worker who has been removed with another last day.
type RemovedError struct {
	// LastDay is written as YYYY-MM-DD.
	LastDay string
}

func (e *RemovedError) Error() string { return "they have been removed already" }

// Add saves a new worker.
func Add(ctx context.Context, pool *pgxpool.Pool, name string, kind Kind) (Worker, error) {
	name, err := cleanName(name)
	if err != nil {
		return Worker{}, err
	}
	worker := Worker{Name: name, Kind: kind}
	if kind != Employee && kind != ChairRenter {
		return Worker{}, ErrInvalidKind
	}
	err = pool.QueryRow(ctx, `INSERT INTO workers (name, kind) VALUES ($1, $2)
		ON CONFLICT (lower(name)) WHERE last_day IS NULL DO NOTHING RETURNING id`, worker.Name, worker.Kind).Scan(&worker.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Worker{}, ErrNameTaken
	}
	return worker, err
}

// Rename changes a worker's name. Invoices already made keep the name they were made with, which
// is the renter's billing name and not this one.
func Rename(ctx context.Context, pool *pgxpool.Pool, id int64, name string) (Worker, error) {
	name, err := cleanName(name)
	if err != nil {
		return Worker{}, err
	}
	var worker Worker
	err = pool.QueryRow(ctx, `UPDATE workers SET name = $2
		WHERE id = $1 AND last_day IS NULL RETURNING id, name, kind`, id, name).
		Scan(&worker.ID, &worker.Name, &worker.Kind)
	if errors.Is(err, pgx.ErrNoRows) {
		return Worker{}, ErrNoWorker
	}
	if pgErr, ok := errors.AsType[*pgconn.PgError](err); ok && pgErr.ConstraintName == "workers_name" {
		return Worker{}, ErrNameTaken
	}
	return worker, err
}

// Remove takes a worker out of the app after their last day at the salon. Everything about them
// is kept. Removing them again with the same day changes nothing.
func Remove(ctx context.Context, pool *pgxpool.Pool, id int64, lastDay, today time.Time) error {
	// A year before this is a typing mistake, such as 0027.
	if lastDay.Year() < 2000 {
		return ErrInvalidDay
	}
	return pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		// The lock waits for sales being saved for them, so that the check below sees them.
		var removed *time.Time
		err := tx.QueryRow(ctx, "SELECT last_day FROM workers WHERE id = $1 FOR UPDATE", id).Scan(&removed)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
			return ErrNoWorker
		case err != nil:
			return err
		case removed != nil && removed.Equal(lastDay):
			return nil
		case removed != nil:
			return &RemovedError{LastDay: removed.Format(time.DateOnly)}
		case lastDay.After(today):
			return ErrFutureDay
		}
		var latest *time.Time
		if err := tx.QueryRow(ctx, `SELECT max(day) FROM (
				-- A day entered by mistake is taken back by setting it to nothing.
				SELECT day FROM sales WHERE worker_id = $1 AND amount_cents <> 0
				UNION ALL
				SELECT sales_day FROM corrections WHERE worker_id = $1
			) AS entries`, id).Scan(&latest); err != nil {
			return err
		}
		if latest != nil && lastDay.Before(*latest) {
			return &SoldLaterError{LatestSale: latest.Format(time.DateOnly)}
		}
		// Rent is billed up to the month of the last day, so it can't end before a month that has
		// been invoiced already. An invoice for a month still to come can be credited.
		var invoiced *time.Time
		if err := tx.QueryRow(ctx, `SELECT max(month) FROM invoices
			WHERE worker_id = $1 AND month <= $2 AND credits IS NULL
				AND NOT EXISTS (SELECT FROM invoices AS notes WHERE notes.credits = invoices.number)`,
			id, today).Scan(&invoiced); err != nil {
			return err
		}
		if invoiced != nil && lastDay.Before(*invoiced) {
			return &InvoicedLaterError{InvoicedMonth: invoiced.Format("2006-01")}
		}
		_, err = tx.Exec(ctx, "UPDATE workers SET last_day = $2 WHERE id = $1", id, lastDay)
		return err
	})
}

// Get returns one worker, removed or not.
func Get(ctx context.Context, db pgx.Tx, id int64) (Worker, error) {
	var w Worker
	err := db.QueryRow(ctx, `SELECT id, name, kind, COALESCE(to_char(last_day, 'YYYY-MM-DD'), '')
		FROM workers WHERE id = $1`, id).Scan(&w.ID, &w.Name, &w.Kind, &w.LastDay)
	if errors.Is(err, pgx.ErrNoRows) {
		return Worker{}, ErrNoWorker
	}
	return w, err
}

// cleanName removes the spaces around a name, and refuses what can't be one.
func cleanName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if name == "" || utf8.RuneCountInString(name) > maxNameLength ||
		strings.ContainsFunc(name, func(r rune) bool { return !unicode.IsPrint(r) }) {
		return "", ErrInvalidName
	}
	return name, nil
}

// List returns every worker in alphabetical order, the removed ones too, because what they did is
// still shown under their name.
func List(ctx context.Context, pool *pgxpool.Pool) ([]Worker, error) {
	// A failed query is reported by CollectRows.
	rows, _ := pool.Query(ctx, `SELECT id, name, kind, COALESCE(to_char(last_day, 'YYYY-MM-DD'), '')
		FROM workers ORDER BY lower(name), id`)
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Worker])
}
