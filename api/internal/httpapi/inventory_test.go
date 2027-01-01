package httpapi_test

import (
	"net/http"
	"slices"
	"strconv"
	"strings"
	"testing"
)

const (
	item1ID = "0b0e8a5c-5d0f-4c8e-9a51-0d6f0c0d0001"
	item2ID = "0b0e8a5c-5d0f-4c8e-9a51-0d6f0c0d0002"
	item3ID = "0b0e8a5c-5d0f-4c8e-9a51-0d6f0c0d0003"
	item1   = "/api/inventory/" + item1ID
	item2   = "/api/inventory/" + item2ID
	item3   = "/api/inventory/" + item3ID
)

func (a *testAPI) saveItem(path, body string) {
	a.t.Helper()
	if status, answer := a.do(http.MethodPut, path, body); status != http.StatusOK {
		a.t.Fatalf("save %s to %s: got %d %s, want 200", body, path, status, answer)
	}
}

func (a *testAPI) wantInventory(want string) {
	a.t.Helper()
	a.wantAnswer(http.MethodGet, "/api/inventory", "", http.StatusOK, want)
}

func TestItemsOfBothKindsAreStoredAndListed(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.wantInventory(`{"items":[]}`)

	api.saveItem(item1, `{"name":"Gel","kind":"usedUp","count":12,"reorderPoint":3}`)
	api.saveItem(item2, `{"name":"Scissors","kind":"lasts","count":4,"reorderPoint":null}`)

	api.wantInventory(`{"items":[` +
		`{"id":"` + item1ID + `","name":"Gel","kind":"usedUp","unit":"pieces","count":12,"reorderPoint":3,"alertPoint":3,"low":false,"orderDetails":null},` +
		`{"id":"` + item2ID + `","name":"Scissors","kind":"lasts","unit":"pieces","count":4,"reorderPoint":null,"alertPoint":null,"low":false,"orderDetails":null}]}`)
}

func TestInventoryNeedsALogin(t *testing.T) {
	t.Parallel()
	api := newAPI(t)
	api.wantStatus(http.MethodGet, "/api/inventory", http.StatusUnauthorized)
	api.wantStatusFor(http.MethodPut, item1, `{"name":"Gel","kind":"lasts","count":1}`, http.StatusUnauthorized)
	api.wantStatus(http.MethodDelete, item1, http.StatusUnauthorized)
}

func TestSavingAnItemAgainReplacesIt(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.saveItem(item1, `{"name":"Gel","kind":"usedUp","count":12,"reorderPoint":3}`)

	const changed = `{"name":"Gel polish","kind":"usedUp","count":11,"reorderPoint":4}`
	api.saveItem(item1, changed)
	// Sending it again after a lost answer must change nothing.
	api.saveItem(item1, changed)

	api.wantInventory(`{"items":[{"id":"` + item1ID + `","name":"Gel polish","kind":"usedUp","unit":"pieces","count":11,"reorderPoint":4,"alertPoint":4,"low":false,"orderDetails":null}]}`)
}

func TestItemChangesKind(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.saveItem(item1, `{"name":"Files","kind":"usedUp","count":12,"reorderPoint":3}`)

	api.saveItem(item1, `{"name":"Files","kind":"lasts","count":12,"reorderPoint":null}`)
	api.wantInventory(`{"items":[{"id":"` + item1ID + `","name":"Files","kind":"lasts","unit":"pieces","count":12,"reorderPoint":null,"alertPoint":null,"low":false,"orderDetails":null}]}`)

	api.saveItem(item1, `{"name":"Files","kind":"usedUp","count":12,"reorderPoint":5}`)
	api.wantInventory(`{"items":[{"id":"` + item1ID + `","name":"Files","kind":"usedUp","unit":"pieces","count":12,"reorderPoint":5,"alertPoint":5,"low":false,"orderDetails":null}]}`)
}

func TestItemIsDeleted(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.saveItem(item1, `{"name":"Gel","kind":"usedUp","count":12,"reorderPoint":3}`)
	api.saveItem(item2, `{"name":"Scissors","kind":"lasts","count":4}`)

	api.wantStatus(http.MethodDelete, item1, http.StatusNoContent)
	const noItem = `{"error":"there is no such item"}`
	api.wantAnswer(http.MethodDelete, item1, "", http.StatusNotFound, noItem)
	api.wantInventory(`{"items":[{"id":"` + item2ID + `","name":"Scissors","kind":"lasts","unit":"pieces","count":4,"reorderPoint":null,"alertPoint":null,"low":false,"orderDetails":null}]}`)
}

func TestUsedUpItemIsLowAtOrBelowItsReorderPoint(t *testing.T) {
	t.Parallel()
	for _, test := range []struct{ kind, count, reorderPoint, low string }{
		{"usedUp", "3", "3", "true"},
		{"usedUp", "4", "3", "false"},
		{"usedUp", "2", "3", "true"},
		{"usedUp", "0", "0", "true"},
		{"usedUp", "1", "0", "false"},
		{"lasts", "0", "null", "false"},
	} {
		t.Run(test.kind+" "+test.count+" of "+test.reorderPoint, func(t *testing.T) {
			t.Parallel()
			api := newLoggedInAPI(t)
			item := `"name":"Gel","kind":"` + test.kind + `","count":` + test.count + `,"reorderPoint":` + test.reorderPoint
			api.saveItem(item1, `{`+item+`}`)
			want := strings.Replace(item, `"count"`, `"unit":"pieces","count"`, 1)
			api.wantInventory(`{"items":[{"id":"` + item1ID + `",` + want + `,"alertPoint":` + test.reorderPoint + `,"low":` + test.low + `,"orderDetails":null}]}`)
		})
	}
}

func TestLowItemsComeFirstThenByName(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	// In Finnish, ä comes before ö and both come after z. Capital letters don't come first.
	for i, name := range []string{"Öljy", "cotton", "Äly", "Zinc", "Brush"} {
		api.saveItem(item1[:len(item1)-1]+strconv.Itoa(i), `{"name":"`+name+`","kind":"lasts","count":1}`)
	}
	for i, name := range []string{"Öljypaperi", "tips", "Älytyyny"} {
		api.saveItem(item2[:len(item2)-2]+"1"+strconv.Itoa(i), `{"name":"`+name+`","kind":"usedUp","count":1,"reorderPoint":1}`)
	}

	var answer struct{ Items []struct{ Name string } }
	api.get("/api/inventory", &answer)
	names := []string{}
	for _, item := range answer.Items {
		names = append(names, item.Name)
	}
	want := []string{"tips", "Älytyyny", "Öljypaperi", "Brush", "cotton", "Zinc", "Äly", "Öljy"}
	if !slices.Equal(names, want) {
		t.Errorf("got %v, want %v", names, want)
	}
}

func TestItemIDThatIsNoUUIDIsNotFound(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	const noItem = `{"error":"there is no such item"}`
	api.wantAnswer(http.MethodPut, "/api/inventory/1", `{"name":"Gel","kind":"lasts","count":1}`, http.StatusNotFound, noItem)
	api.wantAnswer(http.MethodDelete, "/api/inventory/1", "", http.StatusNotFound, noItem)
	api.wantInventory(`{"items":[]}`)
}

func TestItemNameIsTrimmedAndOneToAHundredVisibleCharacters(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	// Ö is one character but two bytes. The spaces don't count.
	longest := strings.Repeat("Ö", 100)
	api.saveItem(item1, `{"name":"  Gel ","kind":"lasts","count":1}`)
	api.saveItem(item2, `{"name":" `+longest+` ","kind":"lasts","count":1}`)

	for _, name := range []string{``, `   `, `Gel\npolish`, `Gel\u0000`, strings.Repeat("a", 101)} {
		api.wantAnswer(http.MethodPut, item3, `{"name":"`+name+`","kind":"lasts","count":1}`,
			http.StatusBadRequest, `{"error":"the name must be 1 to 100 visible characters"}`)
	}

	api.wantInventory(`{"items":[` +
		`{"id":"` + item1ID + `","name":"Gel","kind":"lasts","unit":"pieces","count":1,"reorderPoint":null,"alertPoint":null,"low":false,"orderDetails":null},` +
		`{"id":"` + item2ID + `","name":"` + longest + `","kind":"lasts","unit":"pieces","count":1,"reorderPoint":null,"alertPoint":null,"low":false,"orderDetails":null}]}`)
}

func TestItemNameIsUsedOnlyOnce(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	const taken = `{"error":"there is already an item with that name"}`
	api.saveItem(item1, `{"name":"Äänetön viila","kind":"lasts","count":1}`)
	api.saveItem(item2, `{"name":"Gel","kind":"lasts","count":1}`)

	// A new item, and a new name for an old one.
	api.wantAnswer(http.MethodPut, item3, `{"name":" ÄÄNETÖN VIILA ","kind":"lasts","count":1}`, http.StatusConflict, taken)
	api.wantAnswer(http.MethodPut, item2, `{"name":"äänetön Viila","kind":"lasts","count":1}`, http.StatusConflict, taken)
	// An item keeps its own name, in other letters too.
	api.saveItem(item1, `{"name":"Äänetön viila","kind":"lasts","count":2}`)
	api.saveItem(item1, `{"name":"ÄÄNETÖN viila","kind":"lasts","count":3}`)

	api.wantInventory(`{"items":[` +
		`{"id":"` + item2ID + `","name":"Gel","kind":"lasts","unit":"pieces","count":1,"reorderPoint":null,"alertPoint":null,"low":false,"orderDetails":null},` +
		`{"id":"` + item1ID + `","name":"ÄÄNETÖN viila","kind":"lasts","unit":"pieces","count":3,"reorderPoint":null,"alertPoint":null,"low":false,"orderDetails":null}]}`)
}

func TestNewItemsWithOneNameSentAtOnceAreStoredOnce(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	for round := range 10 {
		name := "Gel " + strconv.Itoa(round)
		done := make(chan int)
		for _, path := range []string{item1, item2} {
			go func() {
				status, _ := api.do(http.MethodPut, path[:len(path)-2]+strconv.Itoa(round)+path[len(path)-1:],
					`{"name":"`+name+`","kind":"lasts","count":1}`)
				done <- status
			}()
		}
		got := []int{<-done, <-done}
		slices.Sort(got)
		if !slices.Equal(got, []int{http.StatusOK, http.StatusConflict}) {
			t.Errorf("%s: got %v, want one stored and one refused", name, got)
		}
	}
}

// The app may send an item again before the first answer has arrived.
func TestOneNewItemSentTwiceAtOnceIsStored(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	for round := range 30 {
		path := item1[:len(item1)-2] + strconv.Itoa(10+round)
		body := `{"name":"Gel ` + strconv.Itoa(round) + `","kind":"lasts","count":1}`
		done := make(chan int)
		for range 4 {
			go func() {
				status, _ := api.do(http.MethodPut, path, body)
				done <- status
			}()
		}
		for range 4 {
			if status := <-done; status != http.StatusOK {
				t.Errorf("round %d: got %d, want 200", round, status)
			}
		}
	}
	// Each was counted once.
	api.wantMovementsAddUp()
}

// wantItemRefused checks that each body is answered 400 with the same error, and stores nothing.
func (a *testAPI) wantItemRefused(message string, bodies ...string) {
	a.t.Helper()
	for _, body := range bodies {
		a.wantAnswer(http.MethodPut, item1, body, http.StatusBadRequest, `{"error":`+message+`}`)
	}
	a.wantInventory(`{"items":[]}`)
}

func TestItemOfNoKindIsRefused(t *testing.T) {
	t.Parallel()
	newLoggedInAPI(t).wantItemRefused(`"the kind must be \"usedUp\" or \"lasts\""`,
		`{"name":"Gel","kind":"used_up","count":1,"reorderPoint":1}`,
		`{"name":"Gel","kind":"","count":1}`,
		`{"name":"Gel","kind":null,"count":1}`,
		`{"name":"Gel","count":1}`)
}

func TestItemCountIsZeroToAHundredThousand(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.wantItemRefused(`"the count must be 0 to 100000"`,
		`{"name":"Gel","kind":"lasts","count":-1}`,
		`{"name":"Gel","kind":"lasts","count":100001}`,
		`{"name":"Gel","kind":"lasts","count":null}`,
		// A missing count must not be saved as none left.
		`{"name":"Gel","kind":"lasts"}`)

	api.saveItem(item1, `{"name":"Brush","kind":"lasts","count":0}`)
	api.saveItem(item2, `{"name":"Cotton","kind":"lasts","count":100000}`)
	api.wantInventory(`{"items":[` +
		`{"id":"` + item1ID + `","name":"Brush","kind":"lasts","unit":"pieces","count":0,"reorderPoint":null,"alertPoint":null,"low":false,"orderDetails":null},` +
		`{"id":"` + item2ID + `","name":"Cotton","kind":"lasts","unit":"pieces","count":100000,"reorderPoint":null,"alertPoint":null,"low":false,"orderDetails":null}]}`)
}

func TestItemHasAReorderPointOnlyWhenItIsUsedUp(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.wantItemRefused(`"the reorder point must be 0 to 100000"`,
		`{"name":"Gel","kind":"usedUp","count":1,"reorderPoint":-1}`,
		`{"name":"Gel","kind":"usedUp","count":1,"reorderPoint":100001}`,
		`{"name":"Gel","kind":"usedUp","count":1,"reorderPoint":null}`,
		`{"name":"Gel","kind":"usedUp","count":1}`)
	api.wantItemRefused(`"only what is used up has a reorder point"`,
		`{"name":"Scissors","kind":"lasts","count":1,"reorderPoint":0}`,
		`{"name":"Scissors","kind":"lasts","count":1,"reorderPoint":3}`)

	api.saveItem(item1, `{"name":"Gel","kind":"usedUp","count":1,"reorderPoint":100000}`)
	api.wantInventory(`{"items":[{"id":"` + item1ID + `","name":"Gel","kind":"usedUp","unit":"pieces","count":1,"reorderPoint":100000,"alertPoint":100000,"low":true,"orderDetails":null}]}`)
}

func TestItemThatIsNotTheExpectedJSONIsRefused(t *testing.T) {
	t.Parallel()
	newLoggedInAPI(t).wantItemRefused(`"send name, kind, count and reorderPoint as JSON"`,
		`{"name":`,
		`[]`,
		`{"name":"Gel","kind":"lasts","count":1.5}`,
		`{"name":"Gel","kind":"lasts","count":"1"}`,
		`{"name":"Gel","kind":"usedUp","count":1,"reorderPoint":1.5}`,
		`{"name":"`+strings.Repeat("a", 20_000)+`","kind":"lasts","count":1}`)
}

func TestDatabaseRefusesAnItemThatMakesNoSense(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.saveItem(item1, `{"name":"Gel","kind":"lasts","count":1}`)

	for _, values := range []string{
		`'', 'lasts', 'pieces', 1, NULL`,
		`repeat('a', 101), 'lasts', 'pieces', 1, NULL`,
		`'GEL', 'lasts', 'pieces', 1, NULL`,
		`'Files', 'other', 'pieces', 1, NULL`,
		`'Files', 'lasts', 'litres', 1, NULL`,
		`'Files', 'lasts', NULL, 1, NULL`,
		`'Files', 'lasts', 'pieces', -1000001, NULL`,
		`'Files', 'lasts', 'pieces', 1000001, NULL`,
		`'Files', 'lasts', 'pieces', 1, 1`,
		`'Files', 'usedUp', 'pieces', 1, NULL`,
		`'Files', 'usedUp', 'pieces', 1, -1`,
		`'Files', 'usedUp', 'pieces', 1, 100001`,
	} {
		query := "INSERT INTO inventory (id, name, kind, unit, count, reorder_point) VALUES ('" + item2ID + "', " + values + ")"
		if _, err := api.pool.Exec(t.Context(), query); err == nil {
			t.Errorf("%s: want the database to refuse it", values)
			api.wantStatus(http.MethodDelete, item2, http.StatusNoContent)
		}
	}
	api.wantInventory(`{"items":[{"id":"` + item1ID + `","name":"Gel","kind":"lasts","unit":"pieces","count":1,"reorderPoint":null,"alertPoint":null,"low":false,"orderDetails":null}]}`)
}

func TestItemIsCountedInItsUnit(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	wantUnit := func(unit string) {
		t.Helper()
		api.wantInventory(`{"items":[{"id":"` + item1ID + `","name":"Gel","kind":"lasts","unit":"` + unit + `","count":1,"reorderPoint":null,"alertPoint":null,"low":false,"orderDetails":null}]}`)
	}

	api.saveItem(item1, `{"name":"Gel","kind":"lasts","count":1}`)
	wantUnit("pieces")
	api.saveItem(item1, `{"name":"Gel","kind":"lasts","unit":"ml","count":1}`)
	wantUnit("ml")
	// The app doesn't send the unit yet, so leaving it out must not change it.
	api.saveItem(item1, `{"name":"Gel","kind":"lasts","count":1}`)
	wantUnit("ml")
	api.saveItem(item1, `{"name":"Gel","kind":"lasts","unit":"bottles","count":1}`)
	wantUnit("bottles")

	for _, unit := range []string{"", "litres", "ML"} {
		api.wantAnswer(http.MethodPut, item1, `{"name":"Gel","kind":"lasts","unit":"`+unit+`","count":1}`,
			http.StatusBadRequest, `{"error":"the unit must be \"ml\", \"pieces\" or \"bottles\""}`)
	}
	wantUnit("bottles")
}
