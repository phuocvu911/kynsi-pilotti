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
