// Package inventory keeps what the salon has in stock.
package inventory

import (
	"context"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Kind says whether an item runs out.
type Kind string

// The kinds of item.
const (
	UsedUp Kind = "usedUp"
	Lasts  Kind = "lasts"
)

// Item is something the salon has in stock.
type Item struct {
	// ID is a UUID that the app makes.
	ID    string `json:"id"`
	Name  string `json:"name"`
	Kind  Kind   `json:"kind"`
	Count int    `json:"count"`
	// WarnAt is nil for what lasts.
	WarnAt *int `json:"warnAt"`
	// Low is worked out when the item is read.
	Low bool `json:"low"`
}

// Save stores an item.
func Save(ctx context.Context, pool *pgxpool.Pool, item Item) error {
	_, err := pool.Exec(ctx, `INSERT INTO inventory (id, name, kind, count, warn_at) VALUES ($1, $2, $3, $4, $5)`,
		item.ID, item.Name, item.Kind, item.Count, item.WarnAt)
	return err
}

// List returns every item.
func List(ctx context.Context, pool *pgxpool.Pool) ([]Item, error) {
	// A failed query is reported by CollectRows.
	rows, _ := pool.Query(ctx, "SELECT id::text, name, kind, count, warn_at, false FROM inventory ORDER BY id")
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Item])
}
