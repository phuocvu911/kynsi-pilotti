package inventory

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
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

// Entry is a movement that the owner enters: a recount or waste. The other reasons are written by
// the app itself.
type Entry struct {
	Reason Reason `json:"reason"`
	// Counted is what the owner counted, only for a stocktake.
	Counted *int `json:"counted"`
	// Quantity is how much went to waste.
	Quantity *int `json:"quantity"`
}

const maxQuantity = 100_000

// Reasons a movement is refused.
var (
	ErrInvalidReason   = errors.New(`the reason must be "stocktake" or "waste"`)
	ErrInvalidCounted  = errors.New("a stocktake needs only counted, 0 to 100000")
	ErrInvalidQuantity = errors.New("waste needs only quantity, 1 to 100000")
	ErrKeyUsed         = errors.New("the key was already used for another movement")
	ErrBelowLimit      = errors.New("what is on hand can't go below -1000000; recount the item first")
)

// Enter applies a movement that the owner entered. The key makes sure that it is applied once.
func Enter(ctx context.Context, pool *pgxpool.Pool, itemID, key string, entry Entry, now time.Time) error {
	m := Movement{Key: key, Reason: entry.Reason, At: now}
	switch entry.Reason {
	case Stocktake:
		if entry.Quantity != nil || entry.Counted == nil || *entry.Counted < 0 || *entry.Counted > maxCount {
			return ErrInvalidCounted
		}
		m.Counted = entry.Counted
	case Waste:
		if entry.Counted != nil || entry.Quantity == nil || *entry.Quantity < 1 || *entry.Quantity > maxQuantity {
			return ErrInvalidQuantity
		}
		m.Change = -*entry.Quantity
	default:
		return ErrInvalidReason
	}
	return pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error { return Apply(ctx, tx, itemID, m) })
}

// Apply locks an item until tx ends, records the movement and changes what is on hand by it. This
// is the only way to change what is on hand. A movement whose key was applied already changes
// nothing, and one used for another movement is ErrKeyUsed. After an error, tx must be rolled back.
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
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return checkRepeat(ctx, tx, itemID, m)
	}
	_, err = tx.Exec(ctx, "UPDATE inventory SET count = count + $2 WHERE id = $1", itemID, m.Change)
	if pgErr, ok := errors.AsType[*pgconn.PgError](err); ok && pgErr.ConstraintName == "inventory_count_check" {
		return ErrBelowLimit
	}
	return err
}

// checkRepeat reports whether the movement stored with m's key is m, and not another one.
func checkRepeat(ctx context.Context, tx pgx.Tx, itemID string, m Movement) error {
	// A stocktake's change depends on what was on hand then, so the counted number is compared.
	var same bool
	err := tx.QueryRow(ctx, `SELECT item_id = $2 AND reason = $3 AND
		CASE WHEN reason = 'stocktake' THEN counted = $5 ELSE change = $4 END
		FROM stock_movements WHERE key = $1`,
		m.Key, itemID, m.Reason, m.Change, m.Counted).Scan(&same)
	if err == nil && !same {
		return ErrKeyUsed
	}
	return err
}

// lock locks an item that is not removed, and returns what is on hand. It is not FOR UPDATE, which
// would also stop the check that a supplier being deleted has no items, and the two can deadlock.
func lock(ctx context.Context, tx pgx.Tx, itemID string) (int, error) {
	var onHand int
	err := tx.QueryRow(ctx, "SELECT count FROM inventory WHERE id = $1 AND removed_at IS NULL FOR NO KEY UPDATE",
		itemID).Scan(&onHand)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, ErrNoItem
	}
	return onHand, err
}
