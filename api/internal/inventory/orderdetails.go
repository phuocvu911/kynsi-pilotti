package inventory

import (
	"context"

	"github.com/jackc/pgx/v5"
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

// SetOrderDetails replaces an item's order details. No stock movement is made.
func SetOrderDetails(ctx context.Context, pool *pgxpool.Pool, itemID string, d OrderDetails) error {
	return pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		if _, err := lock(ctx, tx, itemID); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `UPDATE inventory SET supplier_id = $2, safety_stock = $3, can_order_point = $4,
			target_level = $5, pack_size = $6, pack_price_cents = $7, gel_system = $8, flammable = $9
			WHERE id = $1`, itemID, d.SupplierID, d.SafetyStock, d.CanOrderPoint, d.TargetLevel,
			d.PackSize, d.PackPriceCents, d.GelSystem, d.Flammable)
		return err
	})
}
