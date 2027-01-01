package httpapi

import (
	"net/http"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/inventory"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/stock"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/suppliers"
)

type suggestedOrder struct {
	SupplierID          string          `json:"supplierId"`
	SupplierName        string          `json:"supplierName"`
	LeadTimeDays        int             `json:"leadTimeDays"`
	NeededNow           []suggestedLine `json:"neededNow"`
	WorthAdding         []suggestedLine `json:"worthAdding"`
	ItemsCents          int64           `json:"itemsCents"`
	ShippingCents       int64           `json:"shippingCents"`
	ToFreeShippingCents *int64          `json:"toFreeShippingCents"`
	TotalCents          int64           `json:"totalCents"`
}

type suggestedLine struct {
	ItemID    string         `json:"itemId"`
	Name      string         `json:"name"`
	Unit      inventory.Unit `json:"unit"`
	Count     int            `json:"count"`
	Packs     int            `json:"packs"`
	PackSize  int            `json:"packSize"`
	CostCents int64          `json:"costCents"`
	GelSystem *string        `json:"gelSystem"`
	Flammable bool           `json:"flammable"`
}

func listSuggestedOrders(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		items, err := inventory.List(r.Context(), db)
		if err != nil {
			internalError(w, r, err)
			return
		}
		shops, err := suppliers.List(r.Context(), db)
		if err != nil {
			internalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string][]suggestedOrder{"suggestedOrders": suggest(items, shops)})
	}
}

// suggest is the suggested order of every supplier with something low, in the suppliers' order.
func suggest(items []inventory.Item, shops []suppliers.Supplier) []suggestedOrder {
	// A supplier deleted between the two reads is not in shops, so what was read as its items is left out.
	byID := map[string]inventory.Item{}
	ordered := map[string][]stock.BundleItem{}
	for _, item := range items {
		d := item.OrderDetails
		if d == nil {
			continue
		}
		byID[item.ID] = item
		ordered[d.SupplierID] = append(ordered[d.SupplierID], stock.BundleItem{
			ID: item.ID, Levels: item.Levels(), CanOrderPoint: d.CanOrderPoint,
			TargetLevel: d.TargetLevel, PackSize: d.PackSize, PackPriceCents: d.PackPriceCents,
		})
	}
	lines := func(bundled []stock.BundleLine) []suggestedLine {
		list := make([]suggestedLine, 0, len(bundled))
		for _, line := range bundled {
			item := byID[line.ID]
			list = append(list, suggestedLine{
				ItemID: item.ID, Name: item.Name, Unit: item.Unit, Count: item.Count,
				Packs: line.Packs, PackSize: item.OrderDetails.PackSize, CostCents: line.CostCents,
				GelSystem: item.OrderDetails.GelSystem, Flammable: item.OrderDetails.Flammable,
			})
		}
		return list
	}
	orders := []suggestedOrder{}
	for _, shop := range shops {
		bundle, ok := stock.NewBundle(ordered[shop.ID], shop.ShippingFeeCents, shop.FreeShippingCents)
		if !ok {
			continue
		}
		orders = append(orders, suggestedOrder{
			SupplierID: shop.ID, SupplierName: shop.Name, LeadTimeDays: shop.LeadTimeDays,
			NeededNow: lines(bundle.NeededNow), WorthAdding: lines(bundle.WorthAdding),
			ItemsCents: bundle.ItemsCents, ShippingCents: bundle.ShippingCents,
			ToFreeShippingCents: bundle.ToFreeShippingCents, TotalCents: bundle.TotalCents,
		})
	}
	return orders
}
