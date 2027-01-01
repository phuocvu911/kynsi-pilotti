package httpapi_test

import (
	"net/http"
	"testing"
)

const suggestedOrders = "/api/suggested-orders"

func (a *testAPI) wantSuggestedOrders(want string) {
	a.t.Helper()
	a.wantAnswer(http.MethodGet, suggestedOrders, "", http.StatusOK, want)
}

// addOrderedItem saves a used up item and its order details.
func (a *testAPI) addOrderedItem(path, item, orderDetails string) {
	a.t.Helper()
	a.saveItem(path, item)
	a.saveOrderDetails(path+"/order-details", orderDetails)
}

func TestSuggestedOrdersSayWhatToOrderFromEachSupplier(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, supplierNow))
	api.saveSupplier(supplier1, `{"name":"Tukku","leadTimeDays":3,"freeShippingCents":12100,"shippingFeeCents":790,"termsCheckedOn":"2026-12-01"}`)
	api.saveSupplier(supplier2, `{"name":"Brush","leadTimeDays":0,"freeShippingCents":null,"shippingFeeCents":500,"termsCheckedOn":"2026-12-01"}`)
	// A supplier with nothing low is not in the answer.
	api.saveSupplier(supplier3, supplierBody("Quiet"))

	api.addOrderedItem(item1, `{"name":"Acetone","kind":"usedUp","unit":"ml","count":700,"reorderPoint":780}`,
		`{"supplierId":"`+supplier1ID+`","safetyStock":210,"canOrderPoint":1000,"targetLevel":1400,"packSize":1000,"packPriceCents":1200,"flammable":true}`)
	api.addOrderedItem(item2, `{"name":"Base coat","kind":"usedUp","unit":"bottles","count":3,"reorderPoint":2}`,
		`{"supplierId":"`+supplier1ID+`","safetyStock":1,"canOrderPoint":3,"targetLevel":6,"packSize":1,"packPriceCents":1890,"gelSystem":"LED gel","flammable":false}`)
	api.addOrderedItem(item3, `{"name":"Files","kind":"usedUp","count":40,"reorderPoint":40}`,
		`{"supplierId":"`+supplier2ID+`","safetyStock":10,"canOrderPoint":60,"targetLevel":150,"packSize":50,"packPriceCents":1450,"flammable":false}`)
	const quietID = "0b0e8a5c-5d0f-4c8e-9a51-0d6f0c0d0004"
	api.addOrderedItem("/api/inventory/"+quietID, `{"name":"Top coat","kind":"usedUp","count":5,"reorderPoint":2}`,
		`{"supplierId":"`+supplier3ID+`","safetyStock":1,"canOrderPoint":8,"targetLevel":9,"packSize":1,"packPriceCents":1890,"flammable":false}`)

	api.wantSuggestedOrders(`{"suggestedOrders":[` +
		`{"supplierId":"` + supplier2ID + `","supplierName":"Brush","leadTimeDays":0,"neededNow":[` +
		`{"itemId":"` + item3ID + `","name":"Files","unit":"pieces","count":40,"packs":3,"packSize":50,"costCents":4350,"gelSystem":null,"flammable":false}` +
		`],"worthAdding":[],"itemsCents":4350,"shippingCents":500,"toFreeShippingCents":null,"totalCents":4850},` +
		`{"supplierId":"` + supplier1ID + `","supplierName":"Tukku","leadTimeDays":3,"neededNow":[` +
		`{"itemId":"` + item1ID + `","name":"Acetone","unit":"ml","count":700,"packs":1,"packSize":1000,"costCents":1200,"gelSystem":null,"flammable":true}` +
		`],"worthAdding":[` +
		`{"itemId":"` + item2ID + `","name":"Base coat","unit":"bottles","count":3,"packs":3,"packSize":1,"costCents":5670,"gelSystem":"LED gel","flammable":false}` +
		`],"itemsCents":6870,"shippingCents":790,"toFreeShippingCents":5230,"totalCents":7660}]}`)
}

func TestSuggestedOrdersNeedALogin(t *testing.T) {
	t.Parallel()
	newAPI(t).wantStatus(http.MethodGet, suggestedOrders, http.StatusUnauthorized)
}

const nothingSuggested = `{"suggestedOrders":[]}`

// lowGel is the answer for newOrderedItem's item once it is low with one on hand.
const lowGel = `{"suggestedOrders":[{"supplierId":"` + supplier1ID + `","supplierName":"Tukku","leadTimeDays":3,` +
	`"neededNow":[{"itemId":"` + item1ID + `","name":"Gel","unit":"pieces","count":1,"packs":2,"packSize":10,` +
	`"costCents":4980,"gelSystem":"LED gel","flammable":true}],"worthAdding":[],` +
	`"itemsCents":4980,"shippingCents":990,"toFreeShippingCents":10020,"totalCents":5970}]}`

func TestNothingIsSuggestedWithoutALowItemThatHasOrderDetails(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.wantSuggestedOrders(nothingSuggested)

	// Low, but without order details there is nothing to say about ordering it.
	api.saveItem(item1, `{"name":"Gel","kind":"usedUp","count":0,"reorderPoint":3}`)
	api.saveItem(item2, `{"name":"Scissors","kind":"lasts","count":0}`)
	api.wantSuggestedOrders(nothingSuggested)
}

func TestARecountThatMakesAnItemLowSuggestsAnOrder(t *testing.T) {
	t.Parallel()
	api := newOrderedItem(t)
	api.saveOrderDetails(orderDetails1, details)
	api.wantSuggestedOrders(nothingSuggested)

	api.move(item1, key1, `{"reason":"stocktake","counted":1}`)
	api.wantSuggestedOrders(lowGel)
}

func TestSafetyStockAboveTheReorderPointMakesAnItemNeededNow(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, supplierNow))
	api.saveSupplier(supplier1, supplierBody("Tukku"))
	// Seven is above the reorder point of 3 and below the safety stock of 10.
	api.addOrderedItem(item1, `{"name":"Gel","kind":"usedUp","count":7,"reorderPoint":3}`,
		`{"supplierId":"`+supplier1ID+`","safetyStock":10,"canOrderPoint":8,"targetLevel":20,`+
			`"packSize":10,"packPriceCents":2490,"flammable":false}`)

	api.wantSuggestedOrders(`{"suggestedOrders":[{"supplierId":"` + supplier1ID + `","supplierName":"Tukku","leadTimeDays":3,` +
		`"neededNow":[{"itemId":"` + item1ID + `","name":"Gel","unit":"pieces","count":7,"packs":2,"packSize":10,` +
		`"costCents":4980,"gelSystem":null,"flammable":false}],"worthAdding":[],` +
		`"itemsCents":4980,"shippingCents":990,"toFreeShippingCents":10020,"totalCents":5970}]}`)
}

func TestARemovedItemIsNotSuggested(t *testing.T) {
	t.Parallel()
	api := newOrderedItem(t)
	api.saveOrderDetails(orderDetails1, details)
	api.move(item1, key1, `{"reason":"stocktake","counted":1}`)
	api.wantSuggestedOrders(lowGel)

	api.wantStatus(http.MethodDelete, item1, http.StatusNoContent)
	api.wantSuggestedOrders(nothingSuggested)
}
