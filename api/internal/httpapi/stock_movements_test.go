package httpapi_test

import (
	"net/http"
	"slices"
	"testing"

	"github.com/jackc/pgx/v5"
)

// wantMovements checks an item's movements, oldest first, each as its reason, change and count.
// No endpoint shows them, so they are read from the database. They must also add up to what is
// on hand.
func (a *testAPI) wantMovements(itemID string, want ...string) {
	a.t.Helper()
	rows, _ := a.pool.Query(a.t.Context(), `SELECT reason || ' ' || change || coalesce(' counted ' || counted, '')
		FROM stock_movements WHERE item_id = $1 ORDER BY id`, itemID)
	got, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		a.t.Fatalf("read movements: %v", err)
	}
	if !slices.Equal(got, want) {
		a.t.Errorf("movements of %s:\n got %q\nwant %q", itemID, got, want)
	}
	a.wantMovementsAddUp()
}

func (a *testAPI) wantMovementsAddUp() {
	a.t.Helper()
	var wrong int
	err := a.pool.QueryRow(a.t.Context(), `SELECT count(*) FROM inventory i WHERE count IS DISTINCT FROM
		(SELECT sum(change) FROM stock_movements WHERE item_id = i.id)`).Scan(&wrong)
	if err != nil {
		a.t.Fatalf("add up movements: %v", err)
	}
	if wrong != 0 {
		a.t.Errorf("%d items have movements that don't add up to what is on hand", wrong)
	}
}

func TestSavingAnItemRecordsWhatWasCounted(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-02-10T10:00:00+02:00"))

	api.saveItem(item1, `{"name":"Gel","kind":"lasts","count":12}`)
	api.wantMovements(item1ID, "stocktake 12 counted 12")

	api.saveItem(item1, `{"name":"Gel","kind":"lasts","count":9}`)
	// Sending it again after a lost answer must add nothing.
	api.saveItem(item1, `{"name":"Gel","kind":"lasts","count":9}`)
	api.wantMovements(item1ID, "stocktake 12 counted 12", "stocktake -3 counted 9")

	api.saveItem(item1, `{"name":"Gel polish","kind":"lasts","count":9}`)
	api.wantMovements(item1ID, "stocktake 12 counted 12", "stocktake -3 counted 9")

	// The opening movement has the key that the migration gives to items from before it, and all
	// have the time of the app's clock.
	var opening, timed int
	err := api.pool.QueryRow(t.Context(), `SELECT count(*) FILTER (WHERE key = 'opening:' || item_id),
		count(*) FILTER (WHERE at = '2027-02-10T10:00:00+02:00') FROM stock_movements`).Scan(&opening, &timed)
	if err != nil || opening != 1 || timed != 2 {
		t.Errorf("got %d opening keys and %d movements at the clock's time, %v, want 1 and 2", opening, timed, err)
	}
}

func TestANewItemWithNoneStillHasAnOpeningMovement(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.saveItem(item1, `{"name":"Gel","kind":"lasts","count":0}`)
	api.wantMovements(item1ID, "stocktake 0 counted 0")
}

func TestARemovedItemIsHiddenAndItsMovementsAreKept(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.saveItem(item1, `{"name":"Gel","kind":"lasts","count":4}`)
	api.wantStatus(http.MethodDelete, item1, http.StatusNoContent)
	api.wantInventory(`{"items":[]}`)

	const noItem = `{"error":"there is no such item"}`
	api.wantAnswer(http.MethodDelete, item1, "", http.StatusNotFound, noItem)
	// A late save of the removed item must not bring it back.
	api.wantAnswer(http.MethodPut, item1, `{"name":"Gel","kind":"lasts","count":5}`, http.StatusNotFound, noItem)

	// Its name is free for another item.
	api.saveItem(item2, `{"name":"gel","kind":"lasts","count":1}`)
	api.wantInventory(`{"items":[{"id":"` + item2ID + `","name":"gel","kind":"lasts","unit":"pieces","count":1,"warnAt":null,"low":false}]}`)
	api.wantMovements(item1ID, "stocktake 4 counted 4")
}
