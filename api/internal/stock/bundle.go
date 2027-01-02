package stock

// BundleItem is what an item that is ordered from a supplier brings to a bundle.
type BundleItem struct {
	ID string
	Levels
	// CanOrderPoint is where an item that is not low is worth adding to an order.
	CanOrderPoint int
	// TargetLevel is how much an order should fill the item up to.
	TargetLevel    int
	PackSize       int
	PackPriceCents int64
}

// BundleLine is how much of one item to order.
type BundleLine struct {
	ID        string
	Packs     int
	CostCents int64
}

// Bundle is the items suggested for one order from one supplier.
type Bundle struct {
	// NeededNow are the low items, WorthAdding those that are not low yet.
	NeededNow, WorthAdding []BundleLine
	ItemsCents             int64
	ShippingCents          int64
	// ToFreeShippingCents is how much more makes shipping free.
	ToFreeShippingCents *int64
	TotalCents          int64
}

// NewBundle is the bundle for a supplier's items, each group in their order, and false when none of
// them is low. Shipping is free when the items cost at least freeShippingCents, and never when it is
// nil.
func NewBundle(items []BundleItem, shippingFeeCents int64, freeShippingCents *int64) (Bundle, bool) {
	b := Bundle{NeededNow: []BundleLine{}, WorthAdding: []BundleLine{}}
	for _, item := range items {
		low := item.Low()
		if !low && item.Position() > max(item.CanOrderPoint, item.AlertPoint()) {
			continue
		}
		// An order that stops at the alert point would leave the item low.
		level := max(item.TargetLevel, item.AlertPoint()+1)
		packs := packsToFill(level-item.Position(), item.PackSize)
		if packs == 0 {
			continue
		}
		line := BundleLine{ID: item.ID, Packs: packs, CostCents: int64(packs) * item.PackPriceCents}
		b.ItemsCents += line.CostCents
		if low {
			b.NeededNow = append(b.NeededNow, line)
		} else {
			b.WorthAdding = append(b.WorthAdding, line)
		}
	}
	if len(b.NeededNow) == 0 {
		return Bundle{}, false
	}
	if freeShippingCents == nil || b.ItemsCents < *freeShippingCents {
		b.ShippingCents = shippingFeeCents
		if freeShippingCents != nil {
			missing := *freeShippingCents - b.ItemsCents
			b.ToFreeShippingCents = &missing
		}
	}
	b.TotalCents = b.ItemsCents + b.ShippingCents
	return b, true
}

// packsToFill is the fewest packs that hold at least quantity, which may be zero or less.
func packsToFill(quantity, packSize int) int {
	return max(0, (quantity+packSize-1)/packSize)
}
