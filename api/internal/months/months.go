// Package months closes months, so that what people were paid from can't change.
package months

import (
	"context"
	"errors"
	"time"
	// The server may have no time zones of its own.
	_ "time/tzdata"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/shares"
)

// Reasons a month stays open.
var (
	ErrNotOver = errors.New("the month is not over yet")
	ErrMissing = errors.New("a percentage or VAT rate is missing in the month")
	ErrChanged = errors.New("the shares have changed")
)

// EarlierOpenError is returned when an earlier month with sales has to be closed first.
type EarlierOpenError struct {
	// Month is written as YYYY-MM.
	Month string
}

func (e *EarlierOpenError) Error() string { return "an earlier month with sales is still open" }

// IsClosedDay reports whether err is the database refusing a change to a day in a closed month.
func IsClosedDay(err error) bool {
	pgErr, ok := errors.AsType[*pgconn.PgError](err)
	return ok && pgErr.Code == "KP001"
}

// SeenShare is an employee's share as the owner saw it.
type SeenShare struct {
	WorkerID   int64
	ShareCents int64
}

// Close closes the month that starts on first, and every month before it. Closing it again changes nothing.
// seen holds the shares that the owner saw and agreed to.
func Close(ctx context.Context, pool *pgxpool.Pool, first, now time.Time, seen []SeenShare) error {
	if !isOver(first, now) {
		return ErrNotOver
	}
	return pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		// Waits for changes in progress and holds back new ones, so nothing changes after the checks.
		if _, err := tx.Exec(ctx, "LOCK TABLE closed_months IN EXCLUSIVE MODE"); err != nil {
			return err
		}
		var closed bool
		var earlier *string
		err := tx.QueryRow(ctx, `SELECT
			EXISTS (SELECT FROM closed_months WHERE first_day >= $1),
			(SELECT to_char(min(day), 'YYYY-MM')
				FROM (
					SELECT day FROM sales
						WHERE amount_cents <> 0 OR NOT EXISTS (SELECT FROM workers WHERE id = worker_id AND last_day < day)
					UNION ALL
					SELECT paid_month FROM corrections
				) AS entries
				WHERE day < $1 AND day >= COALESCE(
				(SELECT max(first_day) + interval '1 month' FROM closed_months), '-infinity'))`,
			first).Scan(&closed, &earlier)
		if err != nil || closed {
			return err
		}
		if earlier != nil {
			return &EarlierOpenError{Month: *earlier}
		}
		list, err := shares.ForMonth(ctx, tx, first)
		if err != nil {
			return err
		}
		seenCents := map[int64]int64{}
		for _, share := range seen {
			seenCents[share.WorkerID] = share.ShareCents
		}
		hasChanged := len(seen) != len(list)
		for _, share := range list {
			if share.ShareCents == nil {
				return ErrMissing
			}
			cents, isSeen := seenCents[share.WorkerID]
			hasChanged = hasChanged || !isSeen || cents != *share.ShareCents
		}
		if hasChanged {
			return ErrChanged
		}
		_, err = tx.Exec(ctx, "INSERT INTO closed_months (first_day) VALUES ($1)", first)
		return err
	})
}

// ClosedThrough returns the newest closed month as YYYY-MM, or nil when none is closed.
func ClosedThrough(ctx context.Context, pool *pgxpool.Pool) (*string, error) {
	var month *string
	err := pool.QueryRow(ctx, "SELECT to_char(max(first_day), 'YYYY-MM') FROM closed_months").Scan(&month)
	return month, err
}

var finland = mustLoad("Europe/Helsinki")

func mustLoad(name string) *time.Location {
	location, err := time.LoadLocation(name)
	if err != nil {
		panic(err)
	}
	return location
}

func isOver(first, now time.Time) bool {
	next := time.Date(first.Year(), first.Month()+1, 1, 0, 0, 0, 0, finland)
	return !now.Before(next)
}

// Today is the day in Finland, as midnight UTC like the days from the database.
func Today(now time.Time) time.Time {
	year, month, day := now.In(finland).Date()
	return time.Date(year, month, day, 0, 0, 0, 0, time.UTC)
}
