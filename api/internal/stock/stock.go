// Package stock works out how an item's stock stands.
package stock

// Levels are the numbers of a used up item, all in its unit.
type Levels struct {
	OnHand, OnOrder int
	// ReorderPoint and SafetyStock are the owner's limits, BookedUse what the booked services are
	// expected to use during the lead time.
	ReorderPoint, SafetyStock, BookedUse int
}

// Position is what is on hand plus what is on order.
func (l Levels) Position() int {
	return l.OnHand + l.OnOrder
}

// AlertPoint is the larger of the reorder point, and booked use plus safety stock.
func (l Levels) AlertPoint() int {
	return max(l.ReorderPoint, l.BookedUse+l.SafetyStock)
}

// Low reports whether the position is at or below the alert point.
func (l Levels) Low() bool {
	return l.Position() <= l.AlertPoint()
}
