package inventory

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
)

// Reason says why what is on hand changed.
type Reason string

// The reasons.
const (
	Service   Reason = "service"
	Receipt   Reason = "receipt"
	Waste     Reason = "waste"
	Stocktake Reason = "stocktake"
)

// Movement is one change to what is on hand.
type Movement struct {
	// Key makes sure that the movement is applied once.
	Key    string
	Reason Reason
	// Change is what was added, or taken when below zero. A stocktake has Counted instead, and
	// its change is worked out when it is applied.
	Change  int
	Counted *int
	At      time.Time
}

// Apply locks an item until tx ends, records the movement and changes what is on hand by it. This
// is the only way to change what is on hand. A movement whose key was applied already changes
// nothing. After an error, tx must be rolled back.
func Apply(ctx context.Context, tx pgx.Tx, itemID string, m Movement) error {
	onHand, err := lock(ctx, tx, itemID)
	if err != nil {
		return err
	}
	if m.Reason == Stocktake {
		m.Change = *m.Counted - onHand
	}
	tag, err := tx.Exec(ctx, `INSERT INTO stock_movements (key, item_id, reason, change, counted, at)
		VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (key) DO NOTHING`,
		m.Key, itemID, m.Reason, m.Change, m.Counted, m.At)
	if err != nil || tag.RowsAffected() == 0 {
		return err
	}
	_, err = tx.Exec(ctx, "UPDATE inventory SET count = count + $2 WHERE id = $1", itemID, m.Change)
	return err
}

// lock locks an item that is not removed, and returns what is on hand.
func lock(ctx context.Context, tx pgx.Tx, itemID string) (int, error) {
	var onHand int
	err := tx.QueryRow(ctx, "SELECT count FROM inventory WHERE id = $1 AND removed_at IS NULL FOR UPDATE",
		itemID).Scan(&onHand)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, ErrNoItem
	}
	return onHand, err
}
