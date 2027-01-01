package httpapi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"
)

const (
	supplier1ID = "5a0b1e00-0000-4000-8000-000000000001"
	supplier2ID = "5a0b1e00-0000-4000-8000-000000000002"
	supplier3ID = "5a0b1e00-0000-4000-8000-000000000003"
)

// The database also refuses what the API never sends.
func TestDatabaseRefusesOrderDetailsThatMakeNoSense(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.saveItem(item1, `{"name":"Gel","kind":"usedUp","count":1,"reorderPoint":1}`)
	api.saveItem(item2, `{"name":"Scissors","kind":"lasts","count":1}`)
	insert := "INSERT INTO suppliers (id, name, lead_time_days, free_shipping_cents, shipping_fee_cents, terms_checked_on) VALUES "
	if _, err := api.pool.Exec(t.Context(), insert+"('"+supplier1ID+"', 'Tukku', 3, NULL, 0, '2027-01-01')"); err != nil {
		t.Fatalf("insert a supplier: %v", err)
	}
	for _, values := range []string{
		`'', 3, NULL, 0`,
		`repeat('a', 101), 3, NULL, 0`,
		`'TUKKU', 3, NULL, 0`,
		`'Other', -1, NULL, 0`,
		`'Other', 366, NULL, 0`,
		`'Other', 3, 0, 0`,
		`'Other', 3, 10000001, 0`,
		`'Other', 3, NULL, -1`,
		`'Other', 3, NULL, 10000001`,
		`'Other', 3, NULL, NULL`,
	} {
		if _, err := api.pool.Exec(t.Context(), insert+"('"+supplier2ID+"', "+values+", '2027-01-01')"); err == nil {
			t.Errorf("%s: want the database to refuse it", values)
		}
	}

	const supplier = "'" + supplier1ID + "'"
	update := func(id, set string) error {
		_, err := api.pool.Exec(t.Context(), "UPDATE inventory SET "+set+" WHERE id = '"+id+"'")
		return err
	}
	const all = "supplier_id = " + supplier + ", can_order_point = 1, target_level = 2, pack_size = 3, pack_price_cents = 4"
	for _, set := range []string{
		"supplier_id = " + supplier,
		"can_order_point = 1",
		"target_level = 1",
		"pack_size = 1",
		"pack_price_cents = 1",
		"supplier_id = " + supplier + ", can_order_point = 1, target_level = 2, pack_size = 3",
		"can_order_point = 1, target_level = 2, pack_size = 3, pack_price_cents = 4",
		"supplier_id = '" + supplier2ID + "', can_order_point = 1, target_level = 2, pack_size = 3, pack_price_cents = 4",
		"safety_stock = -1",
		"safety_stock = 100001",
		"gel_system = ''",
		"gel_system = repeat('a', 51)",
	} {
		if err := update(item1ID, set); err == nil {
			t.Errorf("%s: want the database to refuse it", set)
		}
	}
	if err := update(item2ID, all); err == nil {
		t.Error("want the database to refuse a supplier for what lasts")
	}
	if err := update(item1ID, all); err != nil {
		t.Errorf("all five: %v", err)
	}
}

// details is the order details of what is ordered from the first supplier.
const details = `{"supplierId":"` + supplier1ID + `","safetyStock":2,"canOrderPoint":8,"targetLevel":20,` +
	`"packSize":10,"packPriceCents":2490,"gelSystem":"LED gel","flammable":true}`

const orderDetails1 = item1 + "/order-details"

// newOrderedItem is a logged-in API with two suppliers and one used up item.
func newOrderedItem(t *testing.T) *testAPI {
	t.Helper()
	api := newLoggedInAPI(t, at(t, supplierNow))
	api.saveSupplier(supplier1, supplierBody("Tukku"))
	api.saveSupplier(supplier2, supplierBody("Brush"))
	api.saveItem(item1, `{"name":"Gel","kind":"usedUp","count":12,"reorderPoint":3}`)
	return api
}

func (a *testAPI) saveOrderDetails(path, body string) {
	a.t.Helper()
	a.wantAnswer(http.MethodPut, path, body, http.StatusNoContent, "")
}

// wantOrderDetails checks the order details of the only item.
func (a *testAPI) wantOrderDetails(want string) {
	a.t.Helper()
	var answer struct {
		Items []struct{ OrderDetails json.RawMessage }
	}
	a.get("/api/inventory", &answer)
	if len(answer.Items) != 1 || string(answer.Items[0].OrderDetails) != want {
		a.t.Errorf("got %s, want order details %s", answer.Items, want)
	}
}

func TestOrderDetailsAreStoredAndReplaced(t *testing.T) {
	t.Parallel()
	api := newOrderedItem(t)
	api.wantOrderDetails("null")

	api.saveOrderDetails(orderDetails1, details)
	api.wantInventory(`{"items":[{"id":"` + item1ID + `","name":"Gel","kind":"usedUp","unit":"pieces","count":12,"reorderPoint":3,"alertPoint":3,"low":false,"orderDetails":` + details + `}]}`)

	// All are replaced, and the gel system may be left out. Sending it again changes nothing.
	const changed = `{"supplierId":"` + supplier2ID + `","safetyStock":0,"canOrderPoint":5,"targetLevel":30,"packSize":1,"packPriceCents":0,"flammable":false}`
	api.saveOrderDetails(orderDetails1, changed)
	api.saveOrderDetails(orderDetails1, changed)
	api.wantOrderDetails(`{"supplierId":"` + supplier2ID + `","safetyStock":0,"canOrderPoint":5,"targetLevel":30,"packSize":1,"packPriceCents":0,"gelSystem":null,"flammable":false}`)
	// None of this is a change to what is on hand.
	api.wantMovements(item1ID, "stocktake 12 counted 12")
}

func TestOrderDetailsNeedALogin(t *testing.T) {
	t.Parallel()
	api := newAPI(t)
	api.wantStatusFor(http.MethodPut, orderDetails1, details, http.StatusUnauthorized)
	api.wantStatus(http.MethodDelete, orderDetails1, http.StatusUnauthorized)
}

// detailsWith is details with one field written as given, or left out when it is empty.
func detailsWith(field, value string) string {
	fields := strings.Split(strings.Trim(details, "{}"), ",")
	for i, f := range fields {
		if strings.HasPrefix(f, `"`+field+`":`) {
			if value == "" {
				fields = append(fields[:i], fields[i+1:]...)
			} else {
				fields[i] = `"` + field + `":` + value
			}
			break
		}
	}
	return `{` + strings.Join(fields, ",") + `}`
}

// wantDetailsRefused checks that each body is answered 400 with the same error, and stores nothing.
func (a *testAPI) wantDetailsRefused(message string, bodies ...string) {
	a.t.Helper()
	for _, body := range bodies {
		a.wantAnswer(http.MethodPut, orderDetails1, body, http.StatusBadRequest, `{"error":"`+message+`"}`)
	}
	a.wantOrderDetails("null")
}

func TestOrderDetailsHaveLimits(t *testing.T) {
	t.Parallel()
	api := newOrderedItem(t)
	for _, number := range []struct {
		field, message, below, above string
	}{
		{"safetyStock", "the safety stock must be 0 to 100000", "-1", "100001"},
		{"canOrderPoint", "the can-order point must be 0 to 100000", "-1", "100001"},
		{"targetLevel", "the target level must be 0 to 100000", "-1", "100001"},
		{"packSize", "the pack size must be 1 to 100000", "0", "100001"},
		{"packPriceCents", "the pack price must be 0 to 10000000 cents", "-1", "10000001"},
	} {
		// A missing number must not be saved as 0.
		api.wantDetailsRefused(number.message, detailsWith(number.field, ""), detailsWith(number.field, "null"),
			detailsWith(number.field, number.below), detailsWith(number.field, number.above))
	}
	api.wantDetailsRefused("flammable must be true or false", detailsWith("flammable", ""), detailsWith("flammable", "null"))
	api.wantDetailsRefused("the gel system must be 1 to 50 visible characters",
		detailsWith("gelSystem", `""`), detailsWith("gelSystem", `"  "`), detailsWith("gelSystem", `"a\nb"`),
		detailsWith("gelSystem", `"`+strings.Repeat("a", 51)+`"`))
	api.wantDetailsRefused("there is no such supplier", detailsWith("supplierId", ""), detailsWith("supplierId", "null"),
		detailsWith("supplierId", `""`), detailsWith("supplierId", `"1"`), detailsWith("supplierId", `"`+supplier3ID+`"`))
	api.wantDetailsRefused("send supplierId, safetyStock, canOrderPoint, targetLevel, packSize, packPriceCents and flammable as JSON",
		`{"supplierId":`, `[]`, detailsWith("packSize", "1.5"), detailsWith("flammable", `"true"`),
		detailsWith("gelSystem", `"`+strings.Repeat("a", 20_000)+`"`))

	const edges = `{"supplierId":"` + supplier1ID + `","safetyStock":0,"canOrderPoint":0,"targetLevel":0,"packSize":1,"packPriceCents":0,"gelSystem":"x","flammable":false}`
	api.saveOrderDetails(orderDetails1, edges)
	api.wantOrderDetails(edges)
	// Ö is one character but two bytes. The spaces don't count.
	longest := strings.Repeat("Ö", 50)
	upper := `{"supplierId":"` + supplier1ID + `","safetyStock":100000,"canOrderPoint":100000,"targetLevel":100000,"packSize":100000,"packPriceCents":10000000,"gelSystem":"`
	api.saveOrderDetails(orderDetails1, upper+"  "+longest+` ","flammable":true}`)
	api.wantOrderDetails(upper + longest + `","flammable":true}`)
}

func TestOrderDetailsAreOnlyForWhatIsUsedUp(t *testing.T) {
	t.Parallel()
	api := newOrderedItem(t)
	api.saveItem(item1, `{"name":"Gel","kind":"lasts","count":12}`)
	api.wantDetailsRefused("only what is used up has order details", details)
}

func TestOrderDetailsOfNoItemAreNotFound(t *testing.T) {
	t.Parallel()
	api := newOrderedItem(t)
	const noItem = `{"error":"there is no such item"}`
	for _, path := range []string{item2 + "/order-details", "/api/inventory/1/order-details"} {
		api.wantAnswer(http.MethodPut, path, details, http.StatusNotFound, noItem)
	}
	api.wantStatus(http.MethodDelete, item1, http.StatusNoContent)
	api.wantAnswer(http.MethodPut, orderDetails1, details, http.StatusNotFound, noItem)
}

func TestOrderDetailsAreCleared(t *testing.T) {
	t.Parallel()
	api := newOrderedItem(t)
	// Also when there are none.
	api.wantAnswer(http.MethodDelete, orderDetails1, "", http.StatusNoContent, "")

	api.saveOrderDetails(orderDetails1, details)
	api.wantAnswer(http.MethodDelete, orderDetails1, "", http.StatusNoContent, "")
	api.wantOrderDetails("null")
	api.wantCleared(item1ID)
	// The reorder point stays.
	api.wantInventory(`{"items":[{"id":"` + item1ID + `","name":"Gel","kind":"usedUp","unit":"pieces","count":12,"reorderPoint":3,"alertPoint":3,"low":false,"orderDetails":null}]}`)
	api.wantMovements(item1ID, "stocktake 12 counted 12")

	const noItem = `{"error":"there is no such item"}`
	for _, path := range []string{item2 + "/order-details", "/api/inventory/1/order-details"} {
		api.wantAnswer(http.MethodDelete, path, "", http.StatusNotFound, noItem)
	}
	api.wantStatus(http.MethodDelete, item1, http.StatusNoContent)
	api.wantAnswer(http.MethodDelete, orderDetails1, "", http.StatusNotFound, noItem)
}

// wantCleared checks in the database that nothing is left of an item's order details, also of what
// no answer shows.
func (a *testAPI) wantCleared(itemID string) {
	a.t.Helper()
	var cleared bool
	err := a.pool.QueryRow(a.t.Context(), `SELECT num_nonnulls(supplier_id, can_order_point, target_level,
		pack_size, pack_price_cents, gel_system) = 0 AND safety_stock = 0 AND NOT flammable
		FROM inventory WHERE id = $1`, itemID).Scan(&cleared)
	if err != nil || !cleared {
		a.t.Errorf("order details of %s are not cleared: %v", itemID, err)
	}
}

// The web app doesn't know the order details, so what it saves must leave them.
func TestOrderDetailsAreKeptWhenTheItemOrItsStockChanges(t *testing.T) {
	t.Parallel()
	api := newOrderedItem(t)
	api.saveOrderDetails(orderDetails1, details)

	api.saveItem(item1, `{"name":"Gel polish","kind":"usedUp","count":7,"reorderPoint":4}`)
	api.move(item1, key1, `{"reason":"waste","quantity":1}`)
	api.wantOrderDetails(details)
}

func TestAnItemChangedToLastsLosesItsOrderDetails(t *testing.T) {
	t.Parallel()
	api := newOrderedItem(t)
	api.saveOrderDetails(orderDetails1, details)

	api.saveItem(item1, `{"name":"Gel","kind":"lasts","count":12}`)
	api.wantOrderDetails("null")
	api.wantCleared(item1ID)
	// Nor do they come back.
	api.saveItem(item1, `{"name":"Gel","kind":"usedUp","count":12,"reorderPoint":3}`)
	api.wantOrderDetails("null")
}

func TestARemovedItemLosesItsOrderDetails(t *testing.T) {
	t.Parallel()
	api := newOrderedItem(t)
	api.saveOrderDetails(orderDetails1, details)
	api.wantStatus(http.MethodDelete, item1, http.StatusNoContent)
	api.wantCleared(item1ID)
	api.wantMovements(item1ID, "stocktake 12 counted 12")
}

func TestOrderDetailsSavedWhileTheItemChangesToLasts(t *testing.T) {
	t.Parallel()
	api := newOrderedItem(t)
	for round := range 20 {
		api.saveItem(item1, `{"name":"Gel","kind":"usedUp","count":12,"reorderPoint":3}`)
		statuses := api.atOnce(2, func(i int) (string, string) {
			if i == 0 {
				return orderDetails1, details
			}
			return item1, `{"name":"Gel","kind":"lasts","count":12}`
		})
		slices.Sort(statuses)
		// The item is saved. The details are saved before the change, or refused after it.
		if statuses[0] != http.StatusOK || statuses[1] != http.StatusNoContent && statuses[1] != http.StatusBadRequest {
			t.Fatalf("round %d: got %v", round, statuses)
		}
		api.wantCleared(item1ID)
	}
}

func TestASupplierThatAnItemHasIsNotDeleted(t *testing.T) {
	t.Parallel()
	api := newOrderedItem(t)
	api.saveOrderDetails(orderDetails1, details)
	const inUse = `{"error":"an item is still ordered from this supplier"}`
	api.wantAnswer(http.MethodDelete, supplier1, "", http.StatusConflict, inUse)
	api.wantSuppliers(`{"suppliers":[` + listed(supplier2ID, "Brush") + `,` + listed(supplier1ID, "Tukku") + `]}`)
	api.wantOrderDetails(details)

	// A removed item doesn't hold its supplier, and neither does one without order details.
	api.wantStatus(http.MethodDelete, item1, http.StatusNoContent)
	api.wantAnswer(http.MethodDelete, supplier1, "", http.StatusNoContent, "")
}

func TestASupplierDeletedWhileAnItemIsSavedWithIt(t *testing.T) {
	t.Parallel()
	api := newOrderedItem(t)
	for round := range 30 {
		api.saveSupplier(supplier1, supplierBody("Tukku"))
		// In every other round the item already has the supplier.
		api.wantAnswer(http.MethodDelete, orderDetails1, "", http.StatusNoContent, "")
		if round%2 == 1 {
			api.saveOrderDetails(orderDetails1, details)
		}
		saved := make(chan int)
		go func() {
			status, _ := api.do(http.MethodPut, orderDetails1, details)
			saved <- status
		}()
		deleted, _ := api.do(http.MethodDelete, supplier1, "")
		switch status := <-saved; {
		case status == http.StatusNoContent && deleted == http.StatusConflict:
			api.wantOrderDetails(details)
		case status == http.StatusBadRequest && deleted == http.StatusNoContent && round%2 == 0:
			api.wantOrderDetails("null")
		default:
			t.Fatalf("round %d: saving got %d and deleting %d", round, status, deleted)
		}
		api.wantAnswer(http.MethodDelete, orderDetails1, "", http.StatusNoContent, "")
		api.do(http.MethodDelete, supplier1, "")
	}
}

// A second change to a row in one transaction checks its foreign keys again. So saving a new count
// looks at the item's supplier, while deleting that supplier looks at the item.
func TestASupplierDeletedWhileItsItemGetsANewCount(t *testing.T) {
	t.Parallel()
	api := newOrderedItem(t)
	api.saveOrderDetails(orderDetails1, details)
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()

	// Holds the save at its movement, after its first change to the item.
	tx, err := api.pool.Begin(ctx)
	if err != nil {
		t.Fatalf("begin: %v", err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(ctx, "LOCK TABLE stock_movements IN SHARE MODE"); err != nil {
		t.Fatalf("lock the movements: %v", err)
	}

	saved, deleted := make(chan int, 1), make(chan int, 1)
	go func() {
		status, _ := api.do(http.MethodPut, item1, `{"name":"Gel","kind":"usedUp","count":7,"reorderPoint":3}`)
		saved <- status
	}()
	var savePID int32
	api.until(ctx, "the save to wait at its movement", func() (bool, error) {
		err := api.pool.QueryRow(ctx, `SELECT coalesce(min(pid), 0) FROM pg_locks
			WHERE relation = 'stock_movements'::regclass AND NOT granted`).Scan(&savePID)
		return savePID != 0, err
	})
	go func() {
		status, _ := api.do(http.MethodDelete, supplier1, "")
		deleted <- status
	}()
	api.until(ctx, "the delete to answer or to wait for the save", func() (bool, error) {
		var waits bool
		err := api.pool.QueryRow(ctx, `SELECT EXISTS (SELECT FROM pg_stat_activity
			WHERE $1 = ANY (pg_blocking_pids(pid)))`, savePID).Scan(&waits)
		return waits || len(deleted) > 0, err
	})
	if err := tx.Commit(ctx); err != nil {
		t.Fatalf("commit: %v", err)
	}

	answer := func(from chan int) int {
		t.Helper()
		select {
		case status := <-from:
			return status
		case <-ctx.Done():
			t.Fatal("no answer in time")
			return 0
		}
	}
	if save, remove := answer(saved), answer(deleted); save != http.StatusOK || remove != http.StatusConflict {
		t.Fatalf("saving got %d and deleting %d, want 200 and 409", save, remove)
	}
	api.wantOrderDetails(details)
	api.wantOnHand(7)
	api.wantMovements(item1ID, "stocktake 12 counted 12", "stocktake -5 counted 7")
}

// until asks done again and again, until it says yes or ctx ends.
func (a *testAPI) until(ctx context.Context, what string, done func() (bool, error)) {
	a.t.Helper()
	for {
		ok, err := done()
		if err != nil {
			a.t.Fatalf("waiting for %s: %v", what, err)
		}
		if ok {
			return
		}
		// Only to not ask without a break.
		time.Sleep(10 * time.Millisecond)
	}
}
