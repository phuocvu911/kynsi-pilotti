// Package sample fills an empty database with invented data, to try the app with.
package sample

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/billing"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/corrections"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/months"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/sales"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/shares"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/splits"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/workers"
)

// ErrNotEmpty means that the database may hold a real salon's data.
var ErrNotEmpty = errors.New("the database already has workers or business details")

type employee struct {
	name string
	// dayOff is their free weekday, besides Sunday.
	dayOff      time.Weekday
	basisPoints int64
	// raisedTo is their percentage from the current month, or 0 when it stays.
	raisedTo int64
}

var employees = []employee{
	{name: "Liisa", dayOff: time.Monday, basisPoints: 4500},
	{name: "Minna", dayOff: time.Tuesday, basisPoints: 5000, raisedTo: 5500},
	{name: "Sofia", dayOff: time.Wednesday, basisPoints: 6000},
}

var renterNames = []string{"Anh", "Bao"}

// The one correction takes back part of a sale of this employee.
const (
	corrected      = "Minna"
	correctionID   = "5a3b1e00-0000-4000-8000-000000000001"
	correctedCents = -35_00
)

// Fill adds invented data that ends on the day before now: two months and the current one.
func Fill(ctx context.Context, pool *pgxpool.Pool, now time.Time) error {
	if err := checkEmpty(ctx, pool); err != nil {
		return err
	}
	today := months.Today(now)
	current := today.AddDate(0, 0, 1-today.Day())
	first := current.AddDate(0, -2, 0)

	if _, err := addWorkers(ctx, pool, renterNames, workers.ChairRenter); err != nil {
		return err
	}
	ids, err := addEmployees(ctx, pool, first, current)
	if err != nil {
		return err
	}
	if err := addSales(ctx, pool, ids, first, today); err != nil {
		return err
	}
	if err := closeMonth(ctx, pool, first, now); err != nil {
		return err
	}
	return addCorrection(ctx, pool, ids, first)
}

func checkEmpty(ctx context.Context, pool *pgxpool.Pool) error {
	list, err := workers.List(ctx, pool)
	if err != nil {
		return fmt.Errorf("list workers: %w", err)
	}
	business, err := billing.GetBusiness(ctx, pool)
	if err != nil {
		return fmt.Errorf("get business details: %w", err)
	}
	if len(list) > 0 || business != nil {
		return ErrNotEmpty
	}
	return nil
}

func addWorkers(ctx context.Context, pool *pgxpool.Pool, names []string, kind workers.Kind) ([]int64, error) {
	ids := []int64{}
	for _, name := range names {
		worker, err := workers.Add(ctx, pool, name, kind)
		if err != nil {
			return nil, fmt.Errorf("add worker %s: %w", name, err)
		}
		ids = append(ids, worker.ID)
	}
	return ids, nil
}

// addEmployees returns their ids in the order of employees.
func addEmployees(ctx context.Context, pool *pgxpool.Pool, first, current time.Time) ([]int64, error) {
	names := []string{}
	for _, e := range employees {
		names = append(names, e.name)
	}
	ids, err := addWorkers(ctx, pool, names, workers.Employee)
	if err != nil {
		return nil, err
	}
	for i, e := range employees {
		if err := splits.Save(ctx, pool, ids[i], first, e.basisPoints); err != nil {
			return nil, fmt.Errorf("save the percentage of %s: %w", e.name, err)
		}
		if e.raisedTo == 0 {
			continue
		}
		if err := splits.Save(ctx, pool, ids[i], current, e.raisedTo); err != nil {
			return nil, fmt.Errorf("raise the percentage of %s: %w", e.name, err)
		}
	}
	return ids, nil
}

func isWorking(e employee, day time.Time) bool {
	return day.Weekday() != time.Sunday && day.Weekday() != e.dayOff
}

// amountCents is 80 to 400 euros in steps of 50 cents. It looks random, but the same day and
// employee always give the same amount.
func amountCents(day time.Time, i int) int64 {
	dayNumber := day.Unix() / (24 * 60 * 60)
	return 80_00 + (dayNumber*137+int64(i)*211)%641*50
}

func addSales(ctx context.Context, pool *pgxpool.Pool, ids []int64, first, today time.Time) error {
	for day := first; day.Before(today); day = day.AddDate(0, 0, 1) {
		for i, e := range employees {
			if !isWorking(e, day) {
				continue
			}
			total := sales.Total{WorkerID: ids[i], AmountCents: amountCents(day, i)}
			if err := sales.Save(ctx, pool, day, total); err != nil {
				return fmt.Errorf("save the sales of %s on %s: %w", e.name, day.Format(time.DateOnly), err)
			}
		}
	}
	return nil
}

// closeMonth closes the month that starts on first, with the shares it has.
func closeMonth(ctx context.Context, pool *pgxpool.Pool, first, now time.Time) error {
	list, err := shares.ForMonth(ctx, pool, first)
	if err != nil {
		return fmt.Errorf("calculate shares: %w", err)
	}
	seen := []months.SeenShare{}
	for _, share := range list {
		if share.ShareCents == nil {
			return fmt.Errorf("close month: %w", months.ErrMissing)
		}
		seen = append(seen, months.SeenShare{WorkerID: share.WorkerID, ShareCents: *share.ShareCents})
	}
	if err := months.Close(ctx, pool, first, now, seen); err != nil {
		return fmt.Errorf("close month: %w", err)
	}
	return nil
}

// addCorrection takes back part of a sale in the closed month that starts on first.
func addCorrection(ctx context.Context, pool *pgxpool.Pool, ids []int64, first time.Time) error {
	for i, e := range employees {
		if e.name != corrected {
			continue
		}
		day := first.AddDate(0, 0, 9)
		for !isWorking(e, day) {
			day = day.AddDate(0, 0, 1)
		}
		correction := corrections.Correction{ID: correctionID, WorkerID: ids[i], AmountCents: correctedCents}
		if err := corrections.Save(ctx, pool, correction, day); err != nil {
			return fmt.Errorf("save the correction: %w", err)
		}
	}
	return nil
}
