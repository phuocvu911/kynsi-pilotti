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
