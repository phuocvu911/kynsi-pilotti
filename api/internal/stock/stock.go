// Package stock works out how an item's stock stands.
package stock

// Levels are the numbers of a used up item, all in its unit.
type Levels struct {
	OnHand, OnOrder int
}

// Position is what is on hand plus what is on order.
func (l Levels) Position() int {
	return l.OnHand + l.OnOrder
}
