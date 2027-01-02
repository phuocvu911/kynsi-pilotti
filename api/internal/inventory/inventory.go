// Package inventory keeps what the salon has in stock.
package inventory

import (
	"context"
	"crypto/rand"
	"errors"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/stock"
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
	// ReorderPoint is nil for what lasts.
	ReorderPoint *int `json:"reorderPoint"`
	// AlertPoint is nil for what lasts. It and Low are worked out when the item is read.
	AlertPoint *int `json:"alertPoint"`
	Low        bool `json:"low"`
	// OrderDetails is nil for an item without a supplier. Saving an item leaves them alone.
	OrderDetails *OrderDetails `json:"orderDetails"`
}

const (
	maxNameLength = 100
	maxCount      = 100_000
	maxLimit      = 100_000
)

// Reasons a change to the inventory is refused.
var (
	ErrInvalidName         = errors.New("the name must be 1 to 100 visible characters")
	ErrInvalidKind         = errors.New(`the kind must be "usedUp" or "lasts"`)
	ErrInvalidUnit         = errors.New(`the unit must be "ml", "pieces" or "bottles"`)
	ErrInvalidCount        = errors.New("the count must be 0 to 100000")
	ErrInvalidReorderPoint = errors.New("the reorder point must be 0 to 100000")
	ErrNoReorderPoint      = errors.New("only what is used up has a reorder point")
	ErrNameTaken           = errors.New("there is already an item with that name")
	ErrNoItem              = errors.New("there is no such item")
)

// Save stores an item, replacing the one with the same id. A count that differs from what is on
// hand is recorded as counted at now. It returns the item's alert point, nil for what lasts.
func Save(ctx context.Context, pool *pgxpool.Pool, item Item, now time.Time) (*int, error) {
	item.Name = strings.TrimSpace(item.Name)
	if item.Name == "" || utf8.RuneCountInString(item.Name) > maxNameLength ||
		strings.ContainsFunc(item.Name, func(r rune) bool { return !unicode.IsPrint(r) }) {
		return nil, ErrInvalidName
	}
	if item.Kind != UsedUp && item.Kind != Lasts {
		return nil, ErrInvalidKind
	}
	switch item.Unit {
	case "", Millilitres, Pieces, Bottles:
	default:
		return nil, ErrInvalidUnit
	}
	if item.Count < 0 || item.Count > maxCount {
		return nil, ErrInvalidCount
	}
	switch {
	case item.Kind == Lasts && item.ReorderPoint != nil:
		return nil, ErrNoReorderPoint
	case item.Kind == UsedUp && (item.ReorderPoint == nil || *item.ReorderPoint < 0 || *item.ReorderPoint > maxLimit):
		return nil, ErrInvalidReorderPoint
	}
	var point *int
	store := func(tx pgx.Tx) error {
		if err := upsert(ctx, tx, item, now); err != nil {
			return err
		}
		var err error
		point, err = storedAlertPoint(ctx, tx, item.ID)
		return err
	}
	err := pgx.BeginFunc(ctx, pool, store)
	if isNameTaken(err) {
		// The name's index can also stop the same item sent twice at once. By now the other
		// request has stored it, so a second try replaces it.
		err = pgx.BeginFunc(ctx, pool, store)
	}
	if isNameTaken(err) {
		return nil, ErrNameTaken
	}
	if err != nil {
		return nil, err
	}
	return point, nil
}

func upsert(ctx context.Context, tx pgx.Tx, item Item, now time.Time) error {
	// A new item starts with none, and its first count brings it to what was sent.
	tag, err := tx.Exec(ctx, `INSERT INTO inventory (id, name, kind, unit, count, reorder_point)
		VALUES ($1, $2, $3, coalesce(nullif($4, ''), 'pieces'), 0, $5) ON CONFLICT (id) DO NOTHING`,
		item.ID, item.Name, item.Kind, item.Unit, item.ReorderPoint)
	if err != nil {
		return err
	}
	count := Movement{Key: "opening:" + item.ID, Reason: Stocktake, Counted: &item.Count, At: now}
	if tag.RowsAffected() == 0 {
		onHand, err := lock(ctx, tx, item.ID)
		if err != nil {
			return err
		}
		// What lasts is never ordered. This comes first, as the database has no supplier for it.
		if item.Kind == Lasts {
			if _, err := tx.Exec(ctx, "UPDATE inventory SET "+noOrderDetails+" WHERE id = $1", item.ID); err != nil {
				return err
			}
		}
		// An old item without a unit keeps its own.
		_, err = tx.Exec(ctx, `UPDATE inventory SET name = $2, kind = $3,
			unit = coalesce(nullif($4, ''), unit), reorder_point = $5 WHERE id = $1`,
			item.ID, item.Name, item.Kind, item.Unit, item.ReorderPoint)
		// An equal count is no new count, so a repeat changes nothing.
		if err != nil || onHand == item.Count {
			return err
		}
		// A client's keys are UUIDs, so this can't be one of them.
		count.Key = "save:" + rand.Text()
	}
	return Apply(ctx, tx, item.ID, count)
}

// storedAlertPoint is the alert point of an item as it is now stored in tx, nil for what lasts.
func storedAlertPoint(ctx context.Context, tx pgx.Tx, itemID string) (*int, error) {
	var onHand, safetyStock int
	var reorderPoint *int
	err := tx.QueryRow(ctx, "SELECT count, reorder_point, safety_stock FROM inventory WHERE id = $1", itemID).
		Scan(&onHand, &reorderPoint, &safetyStock)
	if err != nil || reorderPoint == nil {
		return nil, err
	}
	point := levels(onHand, *reorderPoint, safetyStock).AlertPoint()
	return &point, nil
}

func isNameTaken(err error) bool {
	pgErr, ok := errors.AsType[*pgconn.PgError](err)
	return ok && pgErr.ConstraintName == "inventory_name"
}

// Delete removes an item. It is only hidden, so that its movements are kept. Its order details are
// cleared, so that a hidden item can't stop its supplier from being deleted.
func Delete(ctx context.Context, pool *pgxpool.Pool, id string, now time.Time) error {
	tag, err := pool.Exec(ctx,
		"UPDATE inventory SET removed_at = $2, "+noOrderDetails+" WHERE id = $1 AND removed_at IS NULL", id, now)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNoItem
	}
	return err
}

// Any reports whether there is an item, also a removed one.
func Any(ctx context.Context, pool *pgxpool.Pool) (bool, error) {
	var found bool
	err := pool.QueryRow(ctx, "SELECT EXISTS (SELECT FROM inventory)").Scan(&found)
	return found, err
}

// List returns every item, the low ones first.
func List(ctx context.Context, pool *pgxpool.Pool) ([]Item, error) {
	// A failed query is reported by CollectRows.
	rows, _ := pool.Query(ctx, `SELECT id::text, name, kind, unit, count, reorder_point,
		supplier_id::text, safety_stock, can_order_point, target_level, pack_size, pack_price_cents,
		gel_system, flammable
		FROM inventory WHERE removed_at IS NULL ORDER BY name, id`)
	items, err := pgx.CollectRows(rows, scanItem)
	// Stable, so that names keep the database's order, which is the Finnish one.
	slices.SortStableFunc(items, func(a, b Item) int {
		switch {
		case a.Low == b.Low:
			return 0
		case a.Low:
			return -1
		}
		return 1
	})
	return items, err
}

// Levels are the numbers of a used up item as it is listed.
func (i Item) Levels() stock.Levels {
	var safetyStock int
	if i.OrderDetails != nil {
		safetyStock = i.OrderDetails.SafetyStock
	}
	return levels(i.Count, *i.ReorderPoint, safetyStock)
}

// levels are the numbers of a used up item. Nothing can be on order before there are orders, and
// there is no booked use before there are bookings.
func levels(onHand, reorderPoint, safetyStock int) stock.Levels {
	return stock.Levels{OnHand: onHand, ReorderPoint: reorderPoint, SafetyStock: safetyStock}
}

func scanItem(row pgx.CollectableRow) (Item, error) {
	var item Item
	var supplierID, gelSystem *string
	var safetyStock int
	var canOrderPoint, targetLevel, packSize *int
	var packPriceCents *int64
	var flammable bool
	err := row.Scan(&item.ID, &item.Name, &item.Kind, &item.Unit, &item.Count, &item.ReorderPoint,
		&supplierID, &safetyStock, &canOrderPoint, &targetLevel, &packSize, &packPriceCents, &gelSystem, &flammable)
	if err == nil && item.ReorderPoint != nil {
		l := levels(item.Count, *item.ReorderPoint, safetyStock)
		alertPoint := l.AlertPoint()
		item.AlertPoint, item.Low = &alertPoint, l.Low()
	}
	// The database has all five of these or none.
	if err == nil && supplierID != nil {
		item.OrderDetails = &OrderDetails{
			SupplierID: *supplierID, SafetyStock: safetyStock, CanOrderPoint: *canOrderPoint,
			TargetLevel: *targetLevel, PackSize: *packSize, PackPriceCents: *packPriceCents,
			GelSystem: gelSystem, Flammable: flammable,
		}
	}
	return item, err
}
