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

// OrderDetails is what ordering an item needs, besides its reorder point.
type OrderDetails struct {
	SupplierID string `json:"supplierId"`
	// SafetyStock is what should be left when a delivery arrives.
	SafetyStock int `json:"safetyStock"`
	// CanOrderPoint is where an item that is not low is worth adding to an order.
	CanOrderPoint int `json:"canOrderPoint"`
	// TargetLevel is how much an order should fill the item up to.
	TargetLevel int `json:"targetLevel"`
	// PackSize is counted in the item's unit.
	PackSize int `json:"packSize"`
	// PackPriceCents includes VAT.
	PackPriceCents int64 `json:"packPriceCents"`
	// GelSystem is nil when the item fits every gel system.
	GelSystem *string `json:"gelSystem"`
	Flammable bool    `json:"flammable"`
}

// noOrderDetails sets the columns of an item without order details.
const noOrderDetails = `supplier_id = NULL, safety_stock = 0, can_order_point = NULL, target_level = NULL,
	pack_size = NULL, pack_price_cents = NULL, gel_system = NULL, flammable = false`

// ClearOrderDetails takes away an item's order details, also when it has none.
func ClearOrderDetails(ctx context.Context, pool *pgxpool.Pool, itemID string) error {
	tag, err := pool.Exec(ctx, "UPDATE inventory SET "+noOrderDetails+" WHERE id = $1 AND removed_at IS NULL", itemID)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNoItem
	}
	return err
}

// The bounds of order details, as the migration has them. The other limits are as for the reorder point.
const (
	maxGelSystemLength = 50
	maxPackPriceCents  = 10_000_000
)

// Reasons order details are refused.
var (
	ErrInvalidSafetyStock   = errors.New("the safety stock must be 0 to 100000")
	ErrInvalidCanOrderPoint = errors.New("the can-order point must be 0 to 100000")
	ErrInvalidTargetLevel   = errors.New("the target level must be 0 to 100000")
	ErrInvalidPackSize      = errors.New("the pack size must be 1 to 100000")
	ErrInvalidPackPrice     = errors.New("the pack price must be 0 to 10000000 cents")
	ErrInvalidGelSystem     = errors.New("the gel system must be 1 to 50 visible characters")
	ErrInvalidFlammable     = errors.New("flammable must be true or false")
	ErrNoSupplier           = errors.New("there is no such supplier")
	ErrNoOrderDetails       = errors.New("only what is used up has order details")
)

// SetOrderDetails replaces an item's order details. The supplier's id must be a UUID. No stock
// movement is made.
func SetOrderDetails(ctx context.Context, pool *pgxpool.Pool, itemID string, d OrderDetails) error {
	switch {
	case d.SafetyStock < 0 || d.SafetyStock > maxLimit:
		return ErrInvalidSafetyStock
	case d.CanOrderPoint < 0 || d.CanOrderPoint > maxLimit:
		return ErrInvalidCanOrderPoint
	case d.TargetLevel < 0 || d.TargetLevel > maxLimit:
		return ErrInvalidTargetLevel
	case d.PackSize < 1 || d.PackSize > maxCount:
		return ErrInvalidPackSize
	case d.PackPriceCents < 0 || d.PackPriceCents > maxPackPriceCents:
		return ErrInvalidPackPrice
	}
	if d.GelSystem != nil {
		name := strings.TrimSpace(*d.GelSystem)
		if name == "" || utf8.RuneCountInString(name) > maxGelSystemLength ||
			strings.ContainsFunc(name, func(r rune) bool { return !unicode.IsPrint(r) }) {
			return ErrInvalidGelSystem
		}
		d.GelSystem = &name
	}
	return pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		if _, err := lock(ctx, tx, itemID); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `UPDATE inventory SET supplier_id = $2, safety_stock = $3, can_order_point = $4,
			target_level = $5, pack_size = $6, pack_price_cents = $7, gel_system = $8, flammable = $9
			WHERE id = $1 AND kind = 'usedUp'`, itemID, d.SupplierID, d.SafetyStock, d.CanOrderPoint,
			d.TargetLevel, d.PackSize, d.PackPriceCents, d.GelSystem, d.Flammable)
		// The database looks for the supplier, so one deleted at the same moment is not missed.
		if pgErr, ok := errors.AsType[*pgconn.PgError](err); ok && pgErr.ConstraintName == "inventory_supplier_id_fkey" {
			return ErrNoSupplier
		}
		if err == nil && tag.RowsAffected() == 0 {
			return ErrNoOrderDetails
		}
		return err
	})
}
