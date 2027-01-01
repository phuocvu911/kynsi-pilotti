package stock_test

import (
	"reflect"
	"strconv"
	"testing"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/stock"
)

// exampleItems are one supplier's items in the acceptance example, with nothing on order.
func exampleItems() []stock.BundleItem {
	return []stock.BundleItem{
		{
			ID: "acetone", Levels: stock.Levels{OnHand: 700, ReorderPoint: 640, SafetyStock: 210, BookedUse: 570},
			CanOrderPoint: 1000, TargetLevel: 1400, PackSize: 1000, PackPriceCents: 1200,
		},
		{
			ID: "wipes", Levels: stock.Levels{OnHand: 240, ReorderPoint: 150, SafetyStock: 50, BookedUse: 100},
			CanOrderPoint: 300, TargetLevel: 700, PackSize: 500, PackPriceCents: 650,
		},
		{
			ID: "base coat", Levels: stock.Levels{OnHand: 3, ReorderPoint: 2, SafetyStock: 1},
			CanOrderPoint: 3, TargetLevel: 6, PackSize: 1, PackPriceCents: 1890,
		},
		{
			ID: "top coat", Levels: stock.Levels{OnHand: 5, ReorderPoint: 2, SafetyStock: 1},
			CanOrderPoint: 3, TargetLevel: 6, PackSize: 1, PackPriceCents: 1890,
		},
		{
			ID: "files", Levels: stock.Levels{OnHand: 70, ReorderPoint: 40, SafetyStock: 10, BookedUse: 20},
			CanOrderPoint: 60, TargetLevel: 150, PackSize: 50, PackPriceCents: 1450,
		},
	}
}

func cents(amount int64) *int64 { return &amount }

func wantBundle(t *testing.T, got stock.Bundle, ok bool, want stock.Bundle) {
	t.Helper()
	if !ok || !reflect.DeepEqual(got, want) {
		t.Errorf("got %t %+v (to free shipping %s), want %+v (to free shipping %s)",
			ok, got, shown(got.ToFreeShippingCents), want, shown(want.ToFreeShippingCents))
	}
}

func shown(amount *int64) string {
	if amount == nil {
		return "none"
	}
	return strconv.FormatInt(*amount, 10)
}

func TestBundleHasWhatIsNeededNowAndWhatIsWorthAdding(t *testing.T) {
	t.Parallel()
	got, ok := stock.NewBundle(exampleItems(), 790, cents(12100))
	wantBundle(t, got, ok, stock.Bundle{
		NeededNow: []stock.BundleLine{{ID: "acetone", Packs: 1, CostCents: 1200}},
		WorthAdding: []stock.BundleLine{
			{ID: "wipes", Packs: 1, CostCents: 650},
			{ID: "base coat", Packs: 3, CostCents: 5670},
		},
		ItemsCents: 7520, ShippingCents: 790, ToFreeShippingCents: cents(4580), TotalCents: 8310,
	})
}

// oneLowItem needs one pack at the given price.
func oneLowItem(packPriceCents int64) []stock.BundleItem {
	return []stock.BundleItem{{
		ID: "gel", Levels: stock.Levels{OnHand: 1, ReorderPoint: 2},
		CanOrderPoint: 3, TargetLevel: 6, PackSize: 10, PackPriceCents: packPriceCents,
	}}
}

func TestShippingIsFreeFromTheLimitOn(t *testing.T) {
	t.Parallel()
	for _, test := range []struct {
		name                    string
		price                   int64
		limit, toFree           *int64
		wantShipping, wantTotal int64
	}{
		{"at the limit", 12100, cents(12100), nil, 0, 12100},
		{"above the limit", 12101, cents(12100), nil, 0, 12101},
		{"one cent under", 12099, cents(12100), cents(1), 790, 12889},
		{"never free", 10_000_000, nil, nil, 790, 10_000_790},
	} {
		got, ok := stock.NewBundle(oneLowItem(test.price), 790, test.limit)
		t.Run(test.name, func(t *testing.T) {
			wantBundle(t, got, ok, stock.Bundle{
				NeededNow:   []stock.BundleLine{{ID: "gel", Packs: 1, CostCents: test.price}},
				WorthAdding: []stock.BundleLine{},
				ItemsCents:  test.price, ShippingCents: test.wantShipping,
				ToFreeShippingCents: test.toFree, TotalCents: test.wantTotal,
			})
		})
	}
}

func TestNothingIsSuggestedWhenNothingIsLow(t *testing.T) {
	t.Parallel()
	// Without acetone, wipes and base coat are still worth adding, but nothing is needed.
	for _, items := range [][]stock.BundleItem{nil, exampleItems()[1:]} {
		got, ok := stock.NewBundle(items, 790, cents(12100))
		if ok || !reflect.DeepEqual(got, stock.Bundle{}) {
			t.Errorf("%d items: got %t %+v, want nothing", len(items), ok, got)
		}
	}
}

func TestPacksFillUpToTheTargetLevelAndEndTheWarning(t *testing.T) {
	t.Parallel()
	for _, test := range []struct {
		name                        string
		levels                      stock.Levels
		target, packSize, wantPacks int
	}{
		{"at the alert point", stock.Levels{OnHand: 5, ReorderPoint: 5}, 20, 10, 2},
		{"exactly whole packs", stock.Levels{OnHand: 5, ReorderPoint: 5}, 25, 10, 2},
		{"one over whole packs", stock.Levels{OnHand: 5, ReorderPoint: 5}, 26, 10, 3},
		{"target below the alert point", stock.Levels{OnHand: 5, ReorderPoint: 8}, 2, 1, 4},
		{"target at the position", stock.Levels{OnHand: 5, ReorderPoint: 5}, 5, 10, 1},
		{"below zero", stock.Levels{OnHand: -15, ReorderPoint: 5}, 20, 10, 4},
		{"some on order", stock.Levels{OnHand: 1, OnOrder: 4, ReorderPoint: 5}, 20, 1, 15},
		{"booked use", stock.Levels{OnHand: 5, ReorderPoint: 1, SafetyStock: 2, BookedUse: 30}, 20, 10, 3},
		// The largest values the app allows, with what is on hand as low as waste can take it.
		{
			"largest",
			stock.Levels{OnHand: -1_000_000, ReorderPoint: 100_000, SafetyStock: 100_000},
			100_000, 1, 1_100_001,
		},
	} {
		items := []stock.BundleItem{{
			ID: "gel", Levels: test.levels, TargetLevel: test.target,
			PackSize: test.packSize, PackPriceCents: 10_000_000,
		}}
		got, ok := stock.NewBundle(items, 0, nil)
		if !ok || len(got.NeededNow) != 1 || got.NeededNow[0].Packs != test.wantPacks {
			t.Errorf("%s: got %t %+v, want %d packs", test.name, ok, got.NeededNow, test.wantPacks)
		}
	}
}

func TestLargestAmountsDoNotOverflow(t *testing.T) {
	t.Parallel()
	item := stock.BundleItem{
		ID: "gel", Levels: stock.Levels{OnHand: -1_000_000},
		TargetLevel: 100_000, PackSize: 1, PackPriceCents: 10_000_000,
	}
	got, ok := stock.NewBundle([]stock.BundleItem{item, item}, 10_000_000, nil)
	if !ok || got.ItemsCents != 22_000_000_000_000 || got.TotalCents != 22_000_010_000_000 {
		t.Errorf("got %t, items %d and total %d", ok, got.ItemsCents, got.TotalCents)
	}
}

func TestAnItemWorthAddingThatNeedsNoPacksIsLeftOut(t *testing.T) {
	t.Parallel()
	// Its position is within the can-order point, and already at its target level.
	full := stock.BundleItem{
		ID: "full", Levels: stock.Levels{OnHand: 8, ReorderPoint: 2},
		CanOrderPoint: 10, TargetLevel: 8, PackSize: 10, PackPriceCents: 500,
	}
	got, ok := stock.NewBundle(append(oneLowItem(1000), full), 790, nil)
	wantBundle(t, got, ok, stock.Bundle{
		NeededNow:   []stock.BundleLine{{ID: "gel", Packs: 1, CostCents: 1000}},
		WorthAdding: []stock.BundleLine{},
		ItemsCents:  1000, ShippingCents: 790, TotalCents: 1790,
	})
}

func TestAnItemWorthAddingWellAboveItsTargetLevelTakesNothingOffTheSum(t *testing.T) {
	t.Parallel()
	// More than a pack above its target level, and still within the can-order point.
	over := stock.BundleItem{
		ID: "over", Levels: stock.Levels{OnHand: 30, ReorderPoint: 2},
		CanOrderPoint: 50, TargetLevel: 5, PackSize: 10, PackPriceCents: 500,
	}
	got, ok := stock.NewBundle(append(oneLowItem(1000), over), 790, nil)
	wantBundle(t, got, ok, stock.Bundle{
		NeededNow:   []stock.BundleLine{{ID: "gel", Packs: 1, CostCents: 1000}},
		WorthAdding: []stock.BundleLine{},
		ItemsCents:  1000, ShippingCents: 790, TotalCents: 1790,
	})
}
