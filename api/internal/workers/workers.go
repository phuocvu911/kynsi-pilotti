// Package workers manages the people who do nails at the salon.
package workers

import (
	"context"
	"errors"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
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
)

// Add saves a new worker.
func Add(ctx context.Context, pool *pgxpool.Pool, name string, kind Kind) (Worker, error) {
	worker := Worker{Name: strings.TrimSpace(name), Kind: kind}
	if worker.Name == "" || utf8.RuneCountInString(worker.Name) > maxNameLength ||
		strings.ContainsFunc(worker.Name, func(r rune) bool { return !unicode.IsPrint(r) }) {
		return Worker{}, ErrInvalidName
	}
	if kind != Employee && kind != ChairRenter {
		return Worker{}, ErrInvalidKind
	}
	err := pool.QueryRow(ctx, `INSERT INTO workers (name, kind) VALUES ($1, $2)
		ON CONFLICT (lower(name)) DO NOTHING RETURNING id`, worker.Name, worker.Kind).Scan(&worker.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Worker{}, ErrNameTaken
	}
	return worker, err
}

// List returns every worker in alphabetical order.
func List(ctx context.Context, pool *pgxpool.Pool) ([]Worker, error) {
	// A failed query is reported by CollectRows.
	rows, _ := pool.Query(ctx, "SELECT id, name, kind FROM workers ORDER BY lower(name)")
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Worker])
}
