// Package workers manages the people who do nails at the salon.
package workers

import (
	"context"
	"errors"
	"strings"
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
}

const maxNameLength = 100

// Reasons a worker is refused.
var (
	ErrInvalidName = errors.New("the name must be 1 to 100 visible characters")
	ErrInvalidKind = errors.New(`the kind must be "employee" or "chair_renter"`)
	ErrNameTaken   = errors.New("there is already a worker with that name")
	ErrNoWorker    = errors.New("there is no such worker")
)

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
		ON CONFLICT (lower(name)) DO NOTHING RETURNING id`, worker.Name, worker.Kind).Scan(&worker.ID)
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
	err = pool.QueryRow(ctx, "UPDATE workers SET name = $2 WHERE id = $1 RETURNING id, name, kind", id, name).
		Scan(&worker.ID, &worker.Name, &worker.Kind)
	if errors.Is(err, pgx.ErrNoRows) {
		return Worker{}, ErrNoWorker
	}
	if pgErr, ok := errors.AsType[*pgconn.PgError](err); ok && pgErr.ConstraintName == "workers_name" {
		return Worker{}, ErrNameTaken
	}
	return worker, err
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

// List returns every worker in alphabetical order.
func List(ctx context.Context, pool *pgxpool.Pool) ([]Worker, error) {
	// A failed query is reported by CollectRows.
	rows, _ := pool.Query(ctx, "SELECT id, name, kind FROM workers ORDER BY lower(name)")
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Worker])
}
