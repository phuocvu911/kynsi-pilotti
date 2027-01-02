package httpapi_test

import (
	"net/http"
	"slices"
	"strconv"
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
	api.wantInventory(`{"items":[{"id":"` + item2ID + `","name":"gel","kind":"lasts","unit":"pieces","count":1,"reorderPoint":null,"alertPoint":null,"low":false,"orderDetails":null}]}`)
	api.wantMovements(item1ID, "stocktake 4 counted 4")
}

const (
	key1 = "c1a0b000-0000-4000-8000-000000000001"
	key2 = "c1a0b000-0000-4000-8000-000000000002"
)

func (a *testAPI) move(item, key, body string) {
	a.t.Helper()
	a.wantAnswer(http.MethodPut, item+"/movements/"+key, body, http.StatusNoContent, "")
}

// wantOnHand checks the count of the only item.
func (a *testAPI) wantOnHand(want int) {
	a.t.Helper()
	var answer struct{ Items []struct{ Count int } }
	a.get("/api/inventory", &answer)
	if len(answer.Items) != 1 || answer.Items[0].Count != want {
		a.t.Errorf("got %v on hand, want %d", answer.Items, want)
	}
}

// newItemWith is a logged-in API with one item.
func newItemWith(t *testing.T, count int) *testAPI {
	t.Helper()
	api := newLoggedInAPI(t)
	api.saveItem(item1, `{"name":"Gel","kind":"usedUp","count":`+strconv.Itoa(count)+`,"reorderPoint":3}`)
	return api
}

func TestRecountAndWasteChangeWhatIsOnHand(t *testing.T) {
	t.Parallel()
	api := newItemWith(t, 10)

	api.move(item1, key1, `{"reason":"stocktake","counted":12}`)
	api.wantOnHand(12)
	api.move(item1, key2, `{"reason":"waste","quantity":2}`)
	api.wantOnHand(10)
	api.wantMovements(item1ID, "stocktake 10 counted 10", "stocktake 2 counted 12", "waste -2")
}

// Recipes are estimates, so more can be wasted than the app thinks is there.
func TestWasteCanTakeWhatIsOnHandBelowZero(t *testing.T) {
	t.Parallel()
	api := newItemWith(t, 1)

	api.move(item1, key1, `{"reason":"waste","quantity":3}`)
	api.wantInventory(`{"items":[{"id":"` + item1ID + `","name":"Gel","kind":"usedUp","unit":"pieces","count":-2,"reorderPoint":3,"alertPoint":3,"low":true,"orderDetails":null}]}`)

	api.move(item1, key2, `{"reason":"stocktake","counted":0}`)
	api.wantOnHand(0)
	api.wantMovements(item1ID, "stocktake 1 counted 1", "waste -3", "stocktake 2 counted 0")
}

func TestAMovementSentAgainIsAppliedOnce(t *testing.T) {
	t.Parallel()
	api := newItemWith(t, 10)

	api.move(item1, key1, `{"reason":"waste","quantity":2}`)
	api.move(item1, key1, `{"reason":"waste","quantity":2}`)
	api.move(item1, key2, `{"reason":"stocktake","counted":5}`)
	// A recount that arrives again must not undo the waste after it.
	api.move(item1, "c1a0b000-0000-4000-8000-000000000003", `{"reason":"waste","quantity":1}`)
	api.move(item1, key2, `{"reason":"stocktake","counted":5}`)

	api.wantOnHand(4)
	api.wantMovements(item1ID, "stocktake 10 counted 10", "waste -2", "stocktake -3 counted 5", "waste -1")
}

func TestAMovementSentManyTimesAtOnceIsAppliedOnce(t *testing.T) {
	t.Parallel()
	api := newItemWith(t, 100)
	for round := range 10 {
		path := item1 + "/movements/c1a0b000-0000-4000-8000-0000000001" + strconv.Itoa(10+round)
		statuses := api.atOnce(8, func(int) (string, string) { return path, `{"reason":"waste","quantity":1}` })
		if !slices.Equal(statuses, slices.Repeat([]int{http.StatusNoContent}, 8)) {
			t.Errorf("round %d: got %v, want 204 for all", round, statuses)
		}
	}
	api.wantOnHand(90)
	api.wantMovementsAddUp()
}

// atOnce sends the requests of request(0) to request(n-1) at the same time, and returns their statuses.
func (a *testAPI) atOnce(n int, request func(int) (path, body string)) []int {
	a.t.Helper()
	done := make(chan int)
	for i := range n {
		path, body := request(i)
		go func() {
			status, _ := a.do(http.MethodPut, path, body)
			done <- status
		}()
	}
	statuses := []int{}
	for range n {
		statuses = append(statuses, <-done)
	}
	return statuses
}

func TestAKeyUsedForAnotherMovementIsRefused(t *testing.T) {
	t.Parallel()
	api := newItemWith(t, 10)
	api.saveItem(item2, `{"name":"Scissors","kind":"lasts","count":4}`)
	api.move(item1, key1, `{"reason":"waste","quantity":2}`)
	api.move(item1, key2, `{"reason":"stocktake","counted":6}`)

	const used = `{"error":"the key was already used for another movement"}`
	for _, other := range []struct{ item, key, body string }{
		{item1, key1, `{"reason":"waste","quantity":3}`},
		{item1, key1, `{"reason":"stocktake","counted":2}`},
		{item2, key1, `{"reason":"waste","quantity":2}`},
		{item1, key2, `{"reason":"stocktake","counted":7}`},
		{item2, key2, `{"reason":"stocktake","counted":6}`},
	} {
		api.wantAnswer(http.MethodPut, other.item+"/movements/"+other.key, other.body, http.StatusConflict, used)
	}

	api.wantMovements(item1ID, "stocktake 10 counted 10", "waste -2", "stocktake -2 counted 6")
	api.wantMovements(item2ID, "stocktake 4 counted 4")
}

func TestMovementsSentAtOnceAllCount(t *testing.T) {
	t.Parallel()
	api := newItemWith(t, 100)
	statuses := api.atOnce(30, func(i int) (string, string) {
		return item1 + "/movements/c1a0b000-0000-4000-8000-0000000002" + strconv.Itoa(10+i), `{"reason":"waste","quantity":1}`
	})
	if !slices.Equal(statuses, slices.Repeat([]int{http.StatusNoContent}, 30)) {
		t.Errorf("got %v, want 204 for all", statuses)
	}
	api.wantOnHand(70)
	api.wantMovementsAddUp()
}

// A recount's change depends on what is on hand, so two must not work it out from the same number.
func TestRecountsSentAtOnceEachLeaveWhatWasCounted(t *testing.T) {
	t.Parallel()
	api := newItemWith(t, 100)
	statuses := api.atOnce(30, func(i int) (string, string) {
		path := item1 + "/movements/c1a0b000-0000-4000-8000-0000000004" + strconv.Itoa(10+i)
		if i%3 == 0 {
			return path, `{"reason":"waste","quantity":1}`
		}
		return path, `{"reason":"stocktake","counted":` + strconv.Itoa(i) + `}`
	})
	if !slices.Equal(statuses, slices.Repeat([]int{http.StatusNoContent}, 30)) {
		t.Errorf("got %v, want 204 for all", statuses)
	}

	// Up to and including each recount, the changes add up to what it counted.
	var recounts, wrong int
	err := api.pool.QueryRow(t.Context(), `SELECT count(*), count(*) FILTER (WHERE counted <> total)
		FROM (SELECT counted, sum(change) OVER (ORDER BY id) AS total FROM stock_movements) m
		WHERE counted IS NOT NULL`).Scan(&recounts, &wrong)
	if err != nil || recounts != 21 || wrong != 0 {
		t.Errorf("%d of %d recounts did not leave what was counted, %v, want none of 21", wrong, recounts, err)
	}
	api.wantMovementsAddUp()
}

func TestMovementsSentWhileTheItemIsRemovedAreAppliedOrRefused(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	for round := range 10 {
		item := item1[:len(item1)-2] + strconv.Itoa(10+round)
		api.saveItem(item, `{"name":"Gel","kind":"lasts","count":20}`)
		removed := make(chan int)
		go func() {
			status, _ := api.do(http.MethodDelete, item, "")
			removed <- status
		}()
		statuses := api.atOnce(8, func(i int) (string, string) {
			key := "c1a0b000-0000-4000-8000-00000005" + strconv.Itoa(10+round) + strconv.Itoa(10+i)
			return item + "/movements/" + key, `{"reason":"waste","quantity":1}`
		})
		if status := <-removed; status != http.StatusNoContent {
			t.Errorf("round %d: removing got %d, want 204", round, status)
		}
		for _, status := range statuses {
			if status != http.StatusNoContent && status != http.StatusNotFound {
				t.Errorf("round %d: got %v, want 204 or 404 for each", round, statuses)
				break
			}
		}
		api.wantInventory(`{"items":[]}`)
	}
	api.wantMovementsAddUp()
}

func TestWhatIsOnHandStopsAtAMillionBelowZero(t *testing.T) {
	t.Parallel()
	api := newItemWith(t, 0)
	waste := func(i int, quantity string) (int, string) {
		t.Helper()
		return api.do(http.MethodPut, item1+"/movements/c1a0b000-0000-4000-8000-0000000003"+strconv.Itoa(10+i),
			`{"reason":"waste","quantity":`+quantity+`}`)
	}
	for i := range 10 {
		if status, body := waste(i, "100000"); status != http.StatusNoContent {
			t.Fatalf("waste %d: got %d %s, want 204", i, status, body)
		}
	}

	status, body := waste(10, "1")
	const want = `{"error":"what is on hand can't go below -1000000; recount the item first"}`
	if status != http.StatusBadRequest || body != want {
		t.Errorf("got %d %s, want 400 %s", status, body, want)
	}
	api.wantOnHand(-1_000_000)
	api.wantMovementsAddUp()
	var movements int
	if err := api.pool.QueryRow(t.Context(), "SELECT count(*) FROM stock_movements").Scan(&movements); err != nil || movements != 11 {
		t.Errorf("got %d movements, %v, want 11", movements, err)
	}

	// The refused movement left its key free.
	api.move(item1, key1, `{"reason":"stocktake","counted":5}`)
	if status, body := waste(10, "1"); status != http.StatusNoContent {
		t.Errorf("waste after recount: got %d %s, want 204", status, body)
	}
	api.wantOnHand(4)
	api.wantMovementsAddUp()
}

func TestAMovementThatMakesNoSenseIsRefused(t *testing.T) {
	t.Parallel()
	api := newItemWith(t, 10)
	path := item1 + "/movements/" + key1
	refused := func(message string, bodies ...string) {
		t.Helper()
		for _, body := range bodies {
			api.wantAnswer(http.MethodPut, path, body, http.StatusBadRequest, `{"error":`+message+`}`)
		}
	}
	refused(`"the reason must be \"stocktake\" or \"waste\""`,
		`{"reason":"service","quantity":1}`,
		`{"reason":"receipt","quantity":1}`,
		`{"reason":"","counted":1}`,
		`{"counted":1}`)
	refused(`"a stocktake needs only counted, 0 to 100000"`,
		`{"reason":"stocktake"}`,
		`{"reason":"stocktake","counted":-1}`,
		`{"reason":"stocktake","counted":100001}`,
		`{"reason":"stocktake","quantity":1}`,
		`{"reason":"stocktake","counted":1,"quantity":1}`)
	refused(`"waste needs only quantity, 1 to 100000"`,
		`{"reason":"waste"}`,
		`{"reason":"waste","quantity":0}`,
		`{"reason":"waste","quantity":-1}`,
		`{"reason":"waste","quantity":100001}`,
		`{"reason":"waste","counted":1}`,
		`{"reason":"waste","quantity":1,"counted":1}`)
	refused(`"send reason with counted or quantity as JSON"`,
		`{"reason":`,
		`[]`,
		`{"reason":"waste","quantity":1.5}`,
		`{"reason":"stocktake","counted":"1"}`)
	api.wantMovements(item1ID, "stocktake 10 counted 10")

	api.move(item1, key1, `{"reason":"stocktake","counted":100000}`)
	api.move(item1, key2, `{"reason":"waste","quantity":100000}`)
	api.wantOnHand(0)
}

func TestAMovementOfNoItemIsNotFound(t *testing.T) {
	t.Parallel()
	api := newItemWith(t, 10)
	const noItem = `{"error":"there is no such item"}`
	const waste = `{"reason":"waste","quantity":1}`
	api.move(item1, key1, waste)
	for _, path := range []string{
		item2 + "/movements/" + key2,
		"/api/inventory/1/movements/" + key2,
		item1 + "/movements/1",
		item1 + "/movements/opening:" + item1ID,
	} {
		api.wantAnswer(http.MethodPut, path, waste, http.StatusNotFound, noItem)
	}
	api.wantMovements(item1ID, "stocktake 10 counted 10", "waste -1")

	// A removed item takes no movements, and no repeats of earlier ones.
	api.wantStatus(http.MethodDelete, item1, http.StatusNoContent)
	api.wantAnswer(http.MethodPut, item1+"/movements/"+key1, waste, http.StatusNotFound, noItem)
	api.wantAnswer(http.MethodPut, item1+"/movements/"+key2, waste, http.StatusNotFound, noItem)
	api.wantMovements(item1ID, "stocktake 10 counted 10", "waste -1")
}

func TestAMovementNeedsALogin(t *testing.T) {
	t.Parallel()
	newAPI(t).wantStatusFor(http.MethodPut, item1+"/movements/"+key1, `{"reason":"waste","quantity":1}`, http.StatusUnauthorized)
}

// The database also refuses what the API never sends, as later phases write movements too.
func TestDatabaseRefusesAMovementThatMakesNoSense(t *testing.T) {
	t.Parallel()
	api := newItemWith(t, 10)
	insert := func(values string) error {
		_, err := api.pool.Exec(t.Context(),
			"INSERT INTO stock_movements (key, item_id, reason, change, counted, at) VALUES ("+values+", now())")
		return err
	}
	const item = "'" + item1ID + "'"
	for _, values := range []string{
		`'', ` + item + `, 'waste', -1, NULL`,
		`repeat('a', 201), ` + item + `, 'waste', -1, NULL`,
		`'opening:` + item1ID + `', ` + item + `, 'waste', -1, NULL`,
		`'a', '` + item2ID + `', 'waste', -1, NULL`,
		`'a', ` + item + `, 'other', -1, NULL`,
		`'a', ` + item + `, 'waste', 1, NULL`,
		`'a', ` + item + `, 'waste', 0, NULL`,
		`'a', ` + item + `, 'receipt', -1, NULL`,
		`'a', ` + item + `, 'receipt', 0, NULL`,
		`'a', ` + item + `, 'service', 0, NULL`,
		`'a', ` + item + `, 'stocktake', 1, NULL`,
		`'a', ` + item + `, 'waste', -1, 1`,
		`'a', ` + item + `, 'stocktake', 1, -1`,
		`'a', ` + item + `, 'stocktake', 1, 100001`,
	} {
		if err := insert(values); err == nil {
			t.Errorf("%s: want the database to refuse it", values)
		}
	}
	// Each reason that later phases use is accepted.
	for _, values := range []string{
		`'b', ` + item + `, 'receipt', 1, NULL`,
		`'c', ` + item + `, 'service', -1, NULL`,
		`'d', ` + item + `, 'stocktake', 0, 10`,
	} {
		if err := insert(values); err != nil {
			t.Errorf("%s: %v", values, err)
		}
	}
}
