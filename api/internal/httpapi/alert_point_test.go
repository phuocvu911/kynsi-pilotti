package httpapi_test

import (
	"net/http"
	"strings"
	"testing"
)

// safetyDetails are order details of the first supplier with this safety stock.
func safetyDetails(safetyStock string) string {
	return strings.Replace(details, `"safetyStock":2`, `"safetyStock":`+safetyStock, 1)
}

// gel is the only item as listed, with a reorder point of 3 until it is saved otherwise.
func gel(count, reorderPoint, alertPoint, low, orderDetails string) string {
	return `{"items":[{"id":"` + item1ID + `","name":"Gel","kind":"usedUp","unit":"pieces","count":` + count +
		`,"reorderPoint":` + reorderPoint + `,"alertPoint":` + alertPoint + `,"low":` + low + `,"orderDetails":` + orderDetails + `}]}`
}

func TestSafetyStockAboveTheReorderPointIsTheAlertPoint(t *testing.T) {
	t.Parallel()
	api := newOrderedItem(t)
	api.saveOrderDetails(orderDetails1, safetyDetails("12"))
	api.wantInventory(gel("12", "3", "12", "true", safetyDetails("12")))

	api.saveItem(item1, `{"name":"Gel","kind":"usedUp","count":13,"reorderPoint":3}`)
	api.wantInventory(gel("13", "3", "12", "false", safetyDetails("12")))

	// A reorder point above the safety stock is the alert point.
	api.saveItem(item1, `{"name":"Gel","kind":"usedUp","count":13,"reorderPoint":14}`)
	api.wantInventory(gel("13", "14", "14", "true", safetyDetails("12")))

	api.saveItem(item1, `{"name":"Gel","kind":"usedUp","count":13,"reorderPoint":3}`)
	api.wantAnswer(http.MethodDelete, orderDetails1, "", http.StatusNoContent, "")
	api.wantInventory(gel("13", "3", "3", "false", "null"))
}

func TestItemThatIsLowThroughItsSafetyStockComesFirst(t *testing.T) {
	t.Parallel()
	api := newOrderedItem(t)
	api.saveItem(item2, `{"name":"Brush","kind":"usedUp","count":8,"reorderPoint":3}`)
	api.saveOrderDetails(orderDetails1, safetyDetails("12"))

	var answer struct{ Items []struct{ Name string } }
	api.get("/api/inventory", &answer)
	if len(answer.Items) != 2 || answer.Items[0].Name != "Gel" {
		t.Errorf("got %v, want Gel first", answer.Items)
	}
}

// wantSaved saves the item and checks the alert point that the answer gives.
func (a *testAPI) wantSaved(body, alertPoint string) {
	a.t.Helper()
	a.wantAnswer(http.MethodPut, item1, body, http.StatusOK, `{"alertPoint":`+alertPoint+`}`)
}

func TestSavingAnItemAnswersItsAlertPoint(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, supplierNow))
	api.saveSupplier(supplier1, supplierBody("Tukku"))
	const used = `{"name":"Gel","kind":"usedUp","count":12,"reorderPoint":3}`
	api.wantSaved(used, "3")
	api.saveOrderDetails(orderDetails1, safetyDetails("8"))

	// A new reorder point below the safety stock, and one above it. Sending one again answers the
	// same, and so does a change of the count alone.
	api.wantSaved(`{"name":"Gel","kind":"usedUp","count":12,"reorderPoint":5}`, "8")
	api.wantSaved(`{"name":"Gel","kind":"usedUp","count":12,"reorderPoint":5}`, "8")
	api.wantSaved(`{"name":"Gel","kind":"usedUp","count":11,"reorderPoint":10}`, "10")
	api.wantSaved(`{"name":"Gel","kind":"usedUp","count":11,"reorderPoint":10}`, "10")

	// What lasts has none, and takes the order details away, so they don't come back.
	api.wantSaved(`{"name":"Gel","kind":"lasts","count":11}`, "null")
	api.wantSaved(`{"name":"Gel","kind":"lasts","count":11}`, "null")
	api.wantSaved(used, "3")
}
