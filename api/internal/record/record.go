// Package record gathers everything that is kept about one worker, such as for a tax inspector.
package record

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/billing"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/corrections"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/invoices"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/shares"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/splits"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/workers"
)

// Record is all that is kept about a worker. A new table that refers to workers belongs here too.
type Record struct {
	Worker workers.Worker
	// Sales are the daily totals, in the order of their days.
	Sales []Sale
	// Months has each month with sales or with corrections paid in it, as the split shows it.
	Months      []Month
	Splits      []splits.Split
	Corrections []Correction
	// Renter is nil when no details for rent invoices were entered.
	Renter *billing.Renter
	// Invoices has every invoice and credit note, the newest first.
	Invoices []invoices.Invoice
}

// Sale is what was sold in a day, including VAT.
type Sale struct {
	Day         string `json:"day"`
	AmountCents int64  `json:"amountCents"`
}

// Month is the worker's share of one month.
type Month struct {
	// Month is written as YYYY-MM.
	Month  string `json:"month"`
	Closed bool   `json:"closed"`
	shares.Share
}

// Correction is a correction with the month it is paid in, written as YYYY-MM.
type Correction struct {
	corrections.Correction
	PaidMonth string `json:"paidMonth"`
}

// Of returns the record of a worker, or workers.ErrNoWorker.
func Of(ctx context.Context, pool *pgxpool.Pool, id int64) (Record, error) {
	var result Record
	// One snapshot, so that a change between the reads can't mix two states.
	options := pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}
	err := pgx.BeginTxFunc(ctx, pool, options, func(tx pgx.Tx) error {
		var err error
		result, err = read(ctx, tx, id)
		return err
	})
	return result, err
}

func read(ctx context.Context, tx pgx.Tx, id int64) (Record, error) {
	var r Record
	var err error
	if r.Worker, err = workers.Get(ctx, tx, id); err != nil {
		return Record{}, err
	}

	// A failed query is reported by CollectRows.
	rows, _ := tx.Query(ctx, `SELECT to_char(day, 'YYYY-MM-DD'), amount_cents
		FROM sales WHERE worker_id = $1 ORDER BY day`, id)
	if r.Sales, err = pgx.CollectRows(rows, pgx.RowToStructByPos[Sale]); err != nil {
		return Record{}, err
	}
	rows, _ = tx.Query(ctx, `SELECT worker_id, to_char(start_date, 'YYYY-MM-DD'), basis_points
		FROM splits WHERE worker_id = $1 ORDER BY start_date`, id)
	if r.Splits, err = pgx.CollectRows(rows, pgx.RowToStructByPos[splits.Split]); err != nil {
		return Record{}, err
	}
	rows, _ = tx.Query(ctx, `SELECT id::text, worker_id, to_char(sales_day, 'YYYY-MM-DD'), amount_cents,
			to_char(paid_month, 'YYYY-MM')
		FROM corrections WHERE worker_id = $1 ORDER BY sales_day, id`, id)
	r.Corrections, err = pgx.CollectRows(rows, func(row pgx.CollectableRow) (Correction, error) {
		var c Correction
		err := row.Scan(&c.ID, &c.WorkerID, &c.Day, &c.AmountCents, &c.PaidMonth)
		return c, err
	})
	if err != nil {
		return Record{}, err
	}
	if r.Months, err = readMonths(ctx, tx, id); err != nil {
		return Record{}, err
	}
	if r.Renter, err = billing.GetRenter(ctx, tx, id); err != nil {
		return Record{}, err
	}
	r.Invoices, err = invoices.ForWorker(ctx, tx, id)
	return r, err
}

// readMonths calculates the worker's months the way the split does.
func readMonths(ctx context.Context, tx pgx.Tx, id int64) ([]Month, error) {
	rows, _ := tx.Query(ctx, `SELECT month, COALESCE(month <= (SELECT max(first_day) FROM closed_months), false)
		FROM (
			SELECT date_trunc('month', day)::date FROM sales WHERE worker_id = $1
			UNION
			SELECT paid_month FROM corrections WHERE worker_id = $1
		) AS months (month) ORDER BY month`, id)
	type month struct {
		First  time.Time
		Closed bool
	}
	list, err := pgx.CollectRows(rows, pgx.RowToStructByPos[month])
	if err != nil {
		return nil, err
	}
	result := []Month{}
	for _, m := range list {
		everyone, err := shares.ForMonth(ctx, tx, m.First)
		if err != nil {
			return nil, err
		}
		for _, share := range everyone {
			if share.WorkerID == id {
				result = append(result, Month{Month: m.First.Format("2006-01"), Closed: m.Closed, Share: share})
			}
		}
	}
	return result, nil
}
