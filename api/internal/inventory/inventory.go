// Package inventory keeps what the salon has in stock.
package inventory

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

// Kind says whether an item runs out.
type Kind string

// The kinds of item.
const (
	UsedUp Kind = "usedUp"
	Lasts  Kind = "lasts"
)

// Unit is what an item is counted in.
type Unit string

// The units.
const (
	Millilitres Unit = "ml"
	Pieces      Unit = "pieces"
	Bottles     Unit = "bottles"
)

// Item is something the salon has in stock.
type Item struct {
	// ID is a UUID that the app makes.
	ID   string `json:"id"`
	Name string `json:"name"`
	Kind Kind   `json:"kind"`
	// Unit is empty in a change that leaves it as it was.
	Unit Unit `json:"unit"`
	// Count is what is on hand.
	Count int `json:"count"`
	// WarnAt is nil for what lasts.
	WarnAt *int `json:"warnAt"`
	// Low is worked out when the item is read.
	Low bool `json:"low"`
}

const (
	maxNameLength = 100
	maxCount      = 100_000
	maxWarnAt     = 100_000
)

// Reasons a change to the inventory is refused.
var (
	ErrInvalidName   = errors.New("the name must be 1 to 100 visible characters")
	ErrInvalidKind   = errors.New(`the kind must be "usedUp" or "lasts"`)
	ErrInvalidUnit   = errors.New(`the unit must be "ml", "pieces" or "bottles"`)
	ErrInvalidCount  = errors.New("the count must be 0 to 100000")
	ErrInvalidWarnAt = errors.New("the warning limit must be 0 to 100000")
	ErrNoWarnAt      = errors.New("only what is used up has a warning limit")
	ErrNameTaken     = errors.New("there is already an item with that name")
	ErrNoItem        = errors.New("there is no such item")
)

// Save stores an item, replacing the one with the same id.
func Save(ctx context.Context, pool *pgxpool.Pool, item Item) error {
	item.Name = strings.TrimSpace(item.Name)
	if item.Name == "" || utf8.RuneCountInString(item.Name) > maxNameLength ||
		strings.ContainsFunc(item.Name, func(r rune) bool { return !unicode.IsPrint(r) }) {
		return ErrInvalidName
	}
	if item.Kind != UsedUp && item.Kind != Lasts {
		return ErrInvalidKind
	}
	switch item.Unit {
	case "", Millilitres, Pieces, Bottles:
	default:
		return ErrInvalidUnit
	}
	if item.Count < 0 || item.Count > maxCount {
		return ErrInvalidCount
	}
	switch {
	case item.Kind == Lasts && item.WarnAt != nil:
		return ErrNoWarnAt
	case item.Kind == UsedUp && (item.WarnAt == nil || *item.WarnAt < 0 || *item.WarnAt > maxWarnAt):
		return ErrInvalidWarnAt
	}
	err := upsert(ctx, pool, item)
	if isNameTaken(err) {
		// The name's index can also stop the same item sent twice at once. By now the other
		// request has stored it, so a second try replaces it.
		err = upsert(ctx, pool, item)
	}
	if isNameTaken(err) {
		return ErrNameTaken
	}
	return err
}

func upsert(ctx context.Context, pool *pgxpool.Pool, item Item) error {
	// A new item without a unit is counted in pieces, and an old one keeps its own.
	_, err := pool.Exec(ctx, `INSERT INTO inventory (id, name, kind, unit, count, warn_at)
		VALUES ($1, $2, $3, coalesce(nullif($4, ''), 'pieces'), $5, $6)
		ON CONFLICT (id) DO UPDATE SET name = excluded.name, kind = excluded.kind,
			unit = coalesce(nullif($4, ''), inventory.unit),
			count = excluded.count, warn_at = excluded.warn_at`,
		item.ID, item.Name, item.Kind, item.Unit, item.Count, item.WarnAt)
	return err
}

func isNameTaken(err error) bool {
	pgErr, ok := errors.AsType[*pgconn.PgError](err)
	return ok && pgErr.ConstraintName == "inventory_name"
}

// Delete removes an item.
func Delete(ctx context.Context, pool *pgxpool.Pool, id string) error {
	tag, err := pool.Exec(ctx, "DELETE FROM inventory WHERE id = $1", id)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNoItem
	}
	return err
}

// Any reports whether there is an item.
func Any(ctx context.Context, pool *pgxpool.Pool) (bool, error) {
	var found bool
	err := pool.QueryRow(ctx, "SELECT EXISTS (SELECT FROM inventory)").Scan(&found)
	return found, err
}

// List returns every item, the low ones first.
func List(ctx context.Context, pool *pgxpool.Pool) ([]Item, error) {
	// A failed query is reported by CollectRows.
	rows, _ := pool.Query(ctx, `SELECT id::text, name, kind, unit, count, warn_at,
		coalesce(count <= warn_at, false) AS low
		FROM inventory ORDER BY low DESC, name, id`)
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Item])
}
