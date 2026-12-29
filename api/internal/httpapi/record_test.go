package httpapi_test

import (
	"encoding/json"
	"maps"
	"net/http"
	"slices"
	"strconv"
	"testing"

	"github.com/jackc/pgx/v5"
)

func TestRecordOfARemovedEmployee(t *testing.T) {
	t.Parallel()
	api := newAPIWithPastWork(t)
	api.removeWorkers("2027-02-02", "1")

	api.wantAnswer(http.MethodGet, "/api/workers/1/record", "", http.StatusOK,
		`{"worker":{"id":1,"name":"Minna","kind":"employee","lastDay":"2027-02-02"},`+
			`"sales":[{"day":"2027-01-15","amountCents":10000},{"day":"2027-02-02","amountCents":10000}],`+
			`"months":[`+
			`{"month":"2027-01","closed":true,"workerId":1,"salesCents":10000,"correctionCents":0,"salesWithoutVatCents":7968,"shareCents":3984,"missing":null},`+
			// (100 € + 20 €) / 1.255 = 95.62 €, and half of it is 47.81 €.
			`{"month":"2027-02","closed":false,"workerId":1,"salesCents":10000,"correctionCents":2000,"salesWithoutVatCents":9562,"shareCents":4781,"missing":null}],`+
			`"splits":[{"workerId":1,"from":"2027-01-01","basisPoints":5000}],`+
			`"corrections":[{"id":"`+minnasCorrection+`","workerId":1,"day":"2027-01-15","amountCents":2000,"paidMonth":"2027-02"}],`+
			`"renter":null,"invoices":[]}`)
}

func TestRecordOfARemovedRenter(t *testing.T) {
	t.Parallel()
	api := newAPIWithPastWork(t)
	api.removeWorkers("2027-02-02", "2")

	const invoice = `"workerId":2,"month":"2027-01","issuedOn":"2027-02-03",`
	api.wantAnswer(http.MethodGet, "/api/workers/2/record", "", http.StatusOK,
		`{"worker":{"id":2,"name":"Anh","kind":"chair_renter","lastDay":"2027-02-02"},`+
			`"sales":[],"months":[],"splits":[],"corrections":[],`+
			`"renter":`+renter+`,`+
			`"invoices":[`+
			`{"number":1003,`+invoice+`"dueOn":"2027-02-17","totalCents":62750,"credits":null,"creditedBy":null},`+
			`{"number":1002,`+invoice+`"dueOn":null,"totalCents":-62750,"credits":1001,"creditedBy":null},`+
			`{"number":1001,`+invoice+`"dueOn":"2027-02-17","totalCents":62750,"credits":null,"creditedBy":1002}]}`)
}

func TestRecordOfNobody(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	for _, path := range []string{"/api/workers/1/record", "/api/workers/minna/record"} {
		api.wantAnswer(http.MethodGet, path, "", http.StatusNotFound, `{"error":"there is no such worker"}`)
	}
	api.newBrowser().wantStatus(http.MethodGet, "/api/workers/1/record", http.StatusUnauthorized)
}

// A tax inspector may ask for the record, so it has a place for every table about a worker, with
// every row, and its months agree with the split screen.
func TestRecordIsComplete(t *testing.T) {
	t.Parallel()
	api := newAPIWithPastWork(t)
	api.removeWorkers("2027-02-02", "1", "2", "3", "4")

	places := map[string]string{
		"sales": "sales", "splits": "splits", "corrections": "corrections", "renters": "renter", "invoices": "invoices",
	}
	rows, _ := api.pool.Query(t.Context(), `SELECT DISTINCT conrelid::regclass::text FROM pg_constraint
		WHERE contype = 'f' AND confrelid = 'workers'::regclass ORDER BY 1`)
	tables, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		t.Fatalf("list the tables about workers: %v", err)
	}
	if len(tables) != len(places) || slices.ContainsFunc(tables, func(table string) bool { return places[table] == "" }) {
		t.Fatalf("tables about workers: got %v, and the record has a place for %v", tables, places)
	}

	for id := 1; id <= 4; id++ {
		var record map[string]json.RawMessage
		api.read("/api/workers/"+strconv.Itoa(id)+"/record", &record)
		for table, place := range places {
			var want int
			if err := api.pool.QueryRow(t.Context(), "SELECT count(*) FROM "+table+" WHERE worker_id = $1", id).Scan(&want); err != nil {
				t.Fatalf("count %s: %v", table, err)
			}
			got := 0
			var list []json.RawMessage
			if json.Unmarshal(record[place], &list) == nil {
				got = len(list)
			} else if string(record[place]) != "null" {
				got = 1
			}
			if got != want {
				t.Errorf("worker %d: got %d in %s, want the %d rows of %s", id, got, place, want, table)
			}
		}

		var months []map[string]any
		if err := json.Unmarshal(record["months"], &months); err != nil {
			t.Fatalf("read the months: %v", err)
		}
		for _, month := range months {
			var split struct{ Shares []map[string]any }
			api.read("/api/shares/"+month["month"].(string), &split)
			delete(month, "month")
			delete(month, "closed")
			if !slices.ContainsFunc(split.Shares, func(share map[string]any) bool { return maps.Equal(share, month) }) {
				t.Errorf("worker %d: %v is not on the split screen, which has %v", id, month, split.Shares)
			}
		}
	}
}

func (a *testAPI) read(path string, into any) {
	a.t.Helper()
	status, body := a.do(http.MethodGet, path, "")
	if err := json.Unmarshal([]byte(body), into); status != http.StatusOK || err != nil {
		a.t.Fatalf("GET %s: got %d %s, %v", path, status, body, err)
	}
}
