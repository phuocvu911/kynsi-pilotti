package stock_test

import (
	"testing"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/stock"
)

func TestPositionIsWhatIsOnHandPlusWhatIsOnOrder(t *testing.T) {
	t.Parallel()
	for _, test := range []struct{ onHand, onOrder, want int }{
		{4, 0, 4},
		{2, 5, 7},
		{-2, 5, 3},
	} {
		got := stock.Levels{OnHand: test.onHand, OnOrder: test.onOrder}.Position()
		if got != test.want {
			t.Errorf("%d on hand and %d on order: got %d, want %d", test.onHand, test.onOrder, got, test.want)
		}
	}
}

func TestAlertPointIsTheLargerOfTheReorderPointAndBookedUsePlusSafetyStock(t *testing.T) {
	t.Parallel()
	for _, test := range []struct{ reorderPoint, bookedUse, safetyStock, want int }{
		{5, 0, 0, 5},
		{3, 0, 8, 8},
		{640, 570, 210, 780},
		// The reorder point is the larger one, and the two are never added.
		{900, 570, 210, 900},
		{780, 570, 210, 780},
	} {
		levels := stock.Levels{
			ReorderPoint: test.reorderPoint, BookedUse: test.bookedUse, SafetyStock: test.safetyStock,
		}
		if got := levels.AlertPoint(); got != test.want {
			t.Errorf("reorder point %d, booked %d, safety %d: got %d, want %d",
				test.reorderPoint, test.bookedUse, test.safetyStock, got, test.want)
		}
	}
}

func TestItemIsLowWhenItsPositionIsAtOrBelowItsAlertPoint(t *testing.T) {
	t.Parallel()
	for _, test := range []struct {
		name   string
		levels stock.Levels
		want   bool
	}{
		{"at the alert point", stock.Levels{OnHand: 5, ReorderPoint: 5}, true},
		{"one above", stock.Levels{OnHand: 6, ReorderPoint: 5}, false},
		{"one below", stock.Levels{OnHand: 4, ReorderPoint: 5}, true},
		{"enough on order", stock.Levels{OnHand: 2, OnOrder: 5, ReorderPoint: 5}, false},
		{"not enough on order", stock.Levels{OnHand: 2, OnOrder: 3, ReorderPoint: 5}, true},
		{"Acetone", stock.Levels{OnHand: 700, ReorderPoint: 640, SafetyStock: 210, BookedUse: 570}, true},
		{"Wipes", stock.Levels{OnHand: 240, ReorderPoint: 150, SafetyStock: 50, BookedUse: 100}, false},
		{"Base coat", stock.Levels{OnHand: 3, ReorderPoint: 2, SafetyStock: 1}, false},
		{"Files", stock.Levels{OnHand: 70, ReorderPoint: 40, SafetyStock: 10, BookedUse: 20}, false},
	} {
		if got := test.levels.Low(); got != test.want {
			t.Errorf("%s: got %t, want %t", test.name, got, test.want)
		}
	}
}
