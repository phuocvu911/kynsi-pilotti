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
		{ID: "acetone", Levels: stock.Levels{OnHand: 700, ReorderPoint: 640, SafetyStock: 210, BookedUse: 570},
			CanOrderPoint: 1000, TargetLevel: 1400, PackSize: 1000, PackPriceCents: 1200},
		{ID: "wipes", Levels: stock.Levels{OnHand: 240, ReorderPoint: 150, SafetyStock: 50, BookedUse: 100},
			CanOrderPoint: 300, TargetLevel: 700, PackSize: 500, PackPriceCents: 650},
		{ID: "base coat", Levels: stock.Levels{OnHand: 3, ReorderPoint: 2, SafetyStock: 1},
			CanOrderPoint: 3, TargetLevel: 6, PackSize: 1, PackPriceCents: 1890},
		{ID: "top coat", Levels: stock.Levels{OnHand: 5, ReorderPoint: 2, SafetyStock: 1},
			CanOrderPoint: 3, TargetLevel: 6, PackSize: 1, PackPriceCents: 1890},
		{ID: "files", Levels: stock.Levels{OnHand: 70, ReorderPoint: 40, SafetyStock: 10, BookedUse: 20},
			CanOrderPoint: 60, TargetLevel: 150, PackSize: 50, PackPriceCents: 1450},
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
	return []stock.BundleItem{{ID: "gel", Levels: stock.Levels{OnHand: 1, ReorderPoint: 2},
		CanOrderPoint: 3, TargetLevel: 6, PackSize: 10, PackPriceCents: packPriceCents}}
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
