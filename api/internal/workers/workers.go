// Package workers manages the people who do nails at the salon.
package workers

import (
	"context"
	"strings"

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

// Add saves a new worker.
func Add(ctx context.Context, pool *pgxpool.Pool, name string, kind Kind) (Worker, error) {
	worker := Worker{Name: strings.TrimSpace(name), Kind: kind}
	err := pool.QueryRow(ctx, "INSERT INTO workers (name, kind) VALUES ($1, $2) RETURNING id",
		worker.Name, worker.Kind).Scan(&worker.ID)
	return worker, err
}

// List returns every worker in alphabetical order.
func List(ctx context.Context, pool *pgxpool.Pool) ([]Worker, error) {
	// A failed query is reported by CollectRows.
	rows, _ := pool.Query(ctx, "SELECT id, name, kind FROM workers ORDER BY lower(name), id")
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Worker])
}
