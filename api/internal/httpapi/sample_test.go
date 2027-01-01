package httpapi_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/sample"
)

func (a *testAPI) fill(now string) error {
	a.t.Helper()
	parsed, err := time.Parse(time.RFC3339, now)
	if err != nil {
		a.t.Fatalf("parse %s: %v", now, err)
	}
	return sample.Fill(a.t.Context(), a.pool, parsed)
}

// An empty month can be closed, and then nothing can be added to it.
func TestSampleDataIsRefusedWhenTheDatabaseHasAClosedMonth(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-02-10T10:00:00+02:00"))
	api.wantStatusFor(http.MethodPut, "/api/closed-months/2026-12", closing(), http.StatusNoContent)

	if err := api.fill("2027-02-10T10:00:00+02:00"); !errors.Is(err, sample.ErrNotEmpty) {
		t.Fatalf("got %v, want ErrNotEmpty", err)
	}
	api.wantAnswer(http.MethodGet, "/api/workers", "", http.StatusOK, `{"workers":[]}`)
	api.wantAnswer(http.MethodGet, "/api/business", "", http.StatusOK, `{"business":null}`)
	api.wantAnswer(http.MethodGet, "/api/closed-months", "", http.StatusOK, `{"closedThrough":"2026-12"}`)
}

func (a *testAPI) get(path string, into any) {
	a.t.Helper()
	status, body := a.do(http.MethodGet, path, "")
	if status != http.StatusOK {
		a.t.Fatalf("get %s: got %d %s, want 200", path, status, body)
	}
	if err := json.Unmarshal([]byte(body), into); err != nil {
		a.t.Fatalf("read %s: %v", body, err)
	}
}

type sampleShare struct {
	WorkerID, SalesCents, CorrectionCents, ShareCents int64
	Missing                                           any
}

// wantSampleShares checks that all three employees have a share in the month, and returns them.
func (a *testAPI) wantSampleShares(month string) []sampleShare {
	a.t.Helper()
	var answer struct{ Shares []sampleShare }
	a.get("/api/shares/"+month, &answer)
	ids := []int64{}
	for _, share := range answer.Shares {
		ids = append(ids, share.WorkerID)
		if share.Missing != nil || share.SalesCents <= 0 || share.ShareCents <= 0 {
			a.t.Errorf("%s: got %+v, want sales and a share with nothing missing", month, share)
		}
	}
	if !slices.Equal(ids, []int64{3, 4, 5}) {
		a.t.Errorf("%s: got shares for %v, want the three employees", month, ids)
	}
	return answer.Shares
}

// salesOn returns what each employee with a saved total sold on a day.
func (a *testAPI) salesOn(day time.Time) map[int64]int64 {
	a.t.Helper()
	var answer struct {
		Sales []struct{ WorkerID, AmountCents int64 }
	}
	a.get("/api/sales/"+day.Format(time.DateOnly), &answer)
	totals := map[int64]int64{}
	for _, total := range answer.Sales {
		totals[total.WorkerID] = total.AmountCents
	}
	return totals
}

func date(year int, month time.Month, day int) time.Time {
	return time.Date(year, month, day, 0, 0, 0, 0, time.UTC)
}

func TestSampleDataHasAClosedMonthAndAnOpenOneWithACorrection(t *testing.T) {
	t.Parallel()
	const now = "2027-02-10T10:00:00+02:00"
	api := newLoggedInAPI(t, at(t, now))
	if err := api.fill(now); err != nil {
		t.Fatalf("fill: %v", err)
	}

	api.wantAnswer(http.MethodGet, "/api/workers", "", http.StatusOK, `{"workers":[`+
		`{"id":1,"name":"Anh","kind":"chair_renter"},{"id":2,"name":"Bao","kind":"chair_renter"},`+
		`{"id":3,"name":"Liisa","kind":"employee"},{"id":4,"name":"Minna","kind":"employee"},`+
		`{"id":5,"name":"Sofia","kind":"employee"}]}`)
	api.wantSplits(`{"splits":[{"workerId":3,"from":"2026-12-01","basisPoints":4500},` +
		`{"workerId":4,"from":"2026-12-01","basisPoints":5000},{"workerId":4,"from":"2027-02-01","basisPoints":5500},` +
		`{"workerId":5,"from":"2026-12-01","basisPoints":6000}]}`)

	api.wantAnswer(http.MethodGet, "/api/closed-months", "", http.StatusOK, `{"closedThrough":"2026-12"}`)
	for _, month := range []string{"2026-12", "2027-02"} {
		for _, share := range api.wantSampleShares(month) {
			if share.CorrectionCents != 0 {
				t.Errorf("%s: got a correction %+v", month, share)
			}
		}
	}

	var paid struct {
		Corrections []struct {
			WorkerID, AmountCents int64
			Day                   string
		}
	}
	api.get("/api/corrections/2027-01", &paid)
	if len(paid.Corrections) != 1 || paid.Corrections[0].WorkerID != 4 || paid.Corrections[0].AmountCents != -3500 {
		t.Fatalf("got %+v, want Minna's 35 euros taken back", paid.Corrections)
	}
	day, err := time.Parse(time.DateOnly, paid.Corrections[0].Day)
	if err != nil || day.Year() != 2026 || day.Month() != time.December || api.salesOn(day)[4] == 0 {
		t.Errorf("the correction is for %s, want a day in December with a sale of Minna", paid.Corrections[0].Day)
	}

	// Hoang can close January as it is.
	seen := []int64{}
	january := api.wantSampleShares("2027-01")
	body := []map[string]int64{}
	for _, share := range january {
		seen = append(seen, share.CorrectionCents)
		body = append(body, map[string]int64{"workerId": share.WorkerID, "shareCents": share.ShareCents})
	}
	if !slices.Equal(seen, []int64{0, -3500, 0}) {
		t.Errorf("got corrections %v in January, want only Minna's", seen)
	}
	text, err := json.Marshal(map[string]any{"shares": body})
	if err != nil {
		t.Fatalf("encode shares: %v", err)
	}
	api.wantStatusFor(http.MethodPut, "/api/closed-months/2027-01", string(text), http.StatusNoContent)
}

func TestSampleSalesAreOnEveryOpenDayUntilYesterday(t *testing.T) {
	t.Parallel()
	const now = "2027-02-10T10:00:00+02:00"
	api := newLoggedInAPI(t, at(t, now))
	if err := api.fill(now); err != nil {
		t.Fatalf("fill: %v", err)
	}

	hasCents := false
	for day := date(2026, time.December, 1); day.Before(date(2027, time.February, 10)); day = day.AddDate(0, 0, 1) {
		totals := api.salesOn(day)
		if isSunday := day.Weekday() == time.Sunday; isSunday != (len(totals) == 0) {
			t.Errorf("%s %s: got %d totals", day.Weekday(), day.Format(time.DateOnly), len(totals))
		}
		for _, cents := range totals {
			hasCents = hasCents || cents%100 != 0
			if cents < 8000 || cents > 40000 {
				t.Errorf("%s: got %d cents, want 80 to 400 euros", day.Format(time.DateOnly), cents)
			}
		}
	}
	if !hasCents {
		t.Error("every total is in whole euros")
	}
	// The first week of February: the salon is open six days, and each employee works five.
	days := map[int64]int{}
	for i := range 7 {
		for worker := range api.salesOn(date(2027, time.February, 1+i)) {
			days[worker]++
		}
	}
	if days[3] != 5 || days[4] != 5 || days[5] != 5 {
		t.Errorf("got working days %v, want 5 each", days)
	}
	for _, day := range []time.Time{date(2026, time.November, 30), date(2027, time.February, 10)} {
		if totals := api.salesOn(day); len(totals) != 0 {
			t.Errorf("%s has sales %v", day.Format(time.DateOnly), totals)
		}
	}
}

// A new server's database has no data yet either, so only where it is tells it apart.
func TestSampleDataIsOnlyForADatabaseOnThisComputer(t *testing.T) {
	t.Parallel()
	// Nothing listens on port 1.
	for hosts, isLocal := range map[string]bool{
		"db.example.com":             false,
		"192.0.2.1":                  false,
		"localhost,db.example.com":   false,
		"db.example.com,localhost":   false,
		"localhost:1":                true,
		"127.0.0.1:1":                true,
		"[::1]:1":                    true,
		"%2Fno-such-socket-folder:1": true,
	} {
		config, err := pgxpool.ParseConfig("postgres://kynsi@" + hosts + "/kynsi?sslmode=disable")
		if err != nil {
			t.Fatalf("parse %s: %v", hosts, err)
		}
		hasTried := false
		config.BeforeConnect = func(context.Context, *pgx.ConnConfig) error {
			hasTried = true
			return errors.New("the test connects to nothing")
		}
		pool, err := pgxpool.NewWithConfig(t.Context(), config)
		if err != nil {
			t.Fatalf("create pool for %s: %v", hosts, err)
		}
		t.Cleanup(pool.Close)

		err = sample.Fill(t.Context(), pool, time.Now())
		if err == nil || errors.Is(err, sample.ErrNotLocal) == isLocal || hasTried != isLocal {
			t.Errorf("%s: got %v and tried to connect %t, want local %t", hosts, err, hasTried, isLocal)
		}
	}
}

// The command leaves migrating to Fill, so that a database it refuses is not migrated.
func TestSampleDataMigratesTheDatabaseFirst(t *testing.T) {
	t.Parallel()
	pool := newDatabase(t)
	// Take away what newDatabase has migrated.
	var schema string
	if err := pool.QueryRow(t.Context(), "SELECT current_schema()").Scan(&schema); err != nil {
		t.Fatalf("read the schema: %v", err)
	}
	name := pgx.Identifier{schema}.Sanitize()
	if _, err := pool.Exec(t.Context(), "DROP SCHEMA "+name+" CASCADE; CREATE SCHEMA "+name); err != nil {
		t.Fatalf("empty the schema: %v", err)
	}

	if err := sample.Fill(t.Context(), pool, time.Now()); err != nil {
		t.Fatalf("fill: %v", err)
	}
}

// Invented data must never be mixed into a real salon's.
func TestSampleDataIsRefusedWhenTheDatabaseHasAWorker(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-02-10T10:00:00+02:00"))
	api.addWorker("Minna", "employee")

	if err := api.fill("2027-02-10T10:00:00+02:00"); !errors.Is(err, sample.ErrNotEmpty) {
		t.Fatalf("got %v, want ErrNotEmpty", err)
	}
	api.wantAnswer(http.MethodGet, "/api/workers", "", http.StatusOK,
		`{"workers":[{"id":1,"name":"Minna","kind":"employee"}]}`)
	api.wantAnswer(http.MethodGet, "/api/business", "", http.StatusOK, `{"business":null}`)
	api.wantAnswer(http.MethodGet, "/api/splits", "", http.StatusOK, `{"splits":[]}`)
}

func TestSampleDataIsRefusedWhenTheDatabaseHasACost(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-02-10T10:00:00+02:00"))
	const cost = `{"day":"2025-03-01","name":"Gel","amountCents":1000,"vatBasisPoints":2550}`
	api.saveCost(cost1, cost)

	if err := api.fill("2027-02-10T10:00:00+02:00"); !errors.Is(err, sample.ErrNotEmpty) {
		t.Fatalf("got %v, want ErrNotEmpty", err)
	}
	api.wantAnswer(http.MethodGet, "/api/workers", "", http.StatusOK, `{"workers":[]}`)
}

func TestSampleDataIsRefusedWhenTheDatabaseHasBusinessDetails(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-02-10T10:00:00+02:00"))
	api.wantStatusFor(http.MethodPut, "/api/business", salon, http.StatusNoContent)

	if err := api.fill("2027-02-10T10:00:00+02:00"); !errors.Is(err, sample.ErrNotEmpty) {
		t.Fatalf("got %v, want ErrNotEmpty", err)
	}
	api.wantAnswer(http.MethodGet, "/api/workers", "", http.StatusOK, `{"workers":[]}`)
	api.wantAnswer(http.MethodGet, "/api/business", "", http.StatusOK, `{"business":`+salon+`}`)
}

// sampleInvoices is every invoice for now in February 2027, the newest first.
const sampleInvoices = `{"invoices":[` +
	`{"number":1006,"workerId":1,"month":"2027-01","issuedOn":"2027-01-02","dueOn":"2027-01-16","totalCents":62750,"credits":null,"creditedBy":null},` +
	`{"number":1005,"workerId":1,"month":"2027-01","issuedOn":"2027-01-02","dueOn":null,"totalCents":-65260,"credits":1003,"creditedBy":null},` +
	`{"number":1004,"workerId":2,"month":"2027-01","issuedOn":"2027-01-01","dueOn":"2027-01-15","totalCents":65000,"credits":null,"creditedBy":null},` +
	`{"number":1003,"workerId":1,"month":"2027-01","issuedOn":"2027-01-01","dueOn":"2027-01-15","totalCents":65260,"credits":null,"creditedBy":1005},` +
	`{"number":1002,"workerId":2,"month":"2026-12","issuedOn":"2026-12-01","dueOn":"2026-12-15","totalCents":65000,"credits":null,"creditedBy":null},` +
	`{"number":1001,"workerId":1,"month":"2026-12","issuedOn":"2026-12-01","dueOn":"2026-12-15","totalCents":62750,"credits":null,"creditedBy":null}]}`

func TestSampleDataHasRentInvoicesAndACreditNote(t *testing.T) {
	t.Parallel()
	const now = "2027-02-10T10:00:00+02:00"
	api := newLoggedInAPI(t, at(t, now))
	if err := api.fill(now); err != nil {
		t.Fatalf("fill: %v", err)
	}

	api.wantAnswer(http.MethodGet, "/api/business", "", http.StatusOK, `{"business":`+salon+`}`)
	bao := `{"name":"Tmi Bao Tran","businessId":"","street":"Esimerkkitie 7","postalCode":"33100","city":"Tampere","rentCents":65000,"chargesVat":false}`
	api.wantAnswer(http.MethodGet, "/api/renters", "", http.StatusOK,
		`{"renters":[{"workerId":1,"details":`+renter+`},{"workerId":2,"details":`+bao+`}]}`)
	api.wantAnswer(http.MethodGet, "/api/invoices", "", http.StatusOK, sampleInvoices)
	api.wantInPDF("/api/invoices/1006/pdf", "Tmi Anh Nguyễn", "1.1.2027–31.1.2027", "627,50")

	// The current month is left for Hoang to bill.
	api.wantStatusFor(http.MethodPost, "/api/invoices", `{"workerId":1,"month":"2027-02"}`, http.StatusCreated)
}

// sampleCosts returns the days and names of a month's costs.
func (a *testAPI) sampleCosts(month string) []string {
	a.t.Helper()
	var answer struct{ Costs []struct{ Day, Name string } }
	a.get("/api/costs/"+month, &answer)
	list := []string{}
	for _, cost := range answer.Costs {
		list = append(list, cost.Day+" "+cost.Name)
	}
	return list
}

func TestSampleDataHasCostsAndABelievableProfit(t *testing.T) {
	t.Parallel()
	const now = "2027-02-10T10:00:00+02:00"
	api := newLoggedInAPI(t, at(t, now))
	if err := api.fill(now); err != nil {
		t.Fatalf("fill: %v", err)
	}

	for month, want := range map[string][]string{
		"2026-12": {
			"2026-12-01 Premises rent", "2026-12-05 Gel and supplies", "2026-12-10 Coffee for customers",
			"2026-12-15 Phone bill", "2026-12-20 Gel and supplies",
		},
		"2027-01": {
			"2027-01-01 Premises rent", "2027-01-05 Gel and supplies", "2027-01-10 Coffee for customers",
			"2027-01-15 Phone bill", "2027-01-20 Gel and supplies",
		},
		// Only up to yesterday.
		"2027-02": {"2027-02-01 Premises rent", "2027-02-05 Gel and supplies"},
	} {
		if got := api.sampleCosts(month); !slices.Equal(got, want) {
			t.Errorf("%s: got costs %v, want %v", month, got, want)
		}
	}

	// Full months leave something but not a fortune. The current one has little in it yet.
	for month, within := range map[string][2]int64{
		"2026-12": {500_00, 6000_00}, "2027-01": {500_00, 6000_00}, "2027-02": {-3000_00, 3000_00},
	} {
		var answer struct {
			ProfitCents *int64
			Missing     any
		}
		api.get("/api/profit/"+month, &answer)
		if answer.Missing != nil || answer.ProfitCents == nil ||
			*answer.ProfitCents < within[0] || *answer.ProfitCents > within[1] {
			t.Errorf("%s: got %+v, want a profit between %d and %d cents", month, answer, within[0], within[1])
		}
	}
}

// On the first of a month it has no sales yet, and early in a year the months before are in the last one.
func TestSampleDataWorksOnTheFirstOfAMonth(t *testing.T) {
	t.Parallel()
	for _, test := range []struct {
		now, closed, open, current string
		yesterday                  time.Time
	}{
		// Still 31 December in UTC, but not in Finland.
		{"2026-12-31T22:30:00Z", "2026-11", "2026-12", "2027-01", date(2026, time.December, 31)},
		{"2027-03-01T10:00:00+02:00", "2027-01", "2027-02", "2027-03", date(2027, time.February, 27)},
	} {
		t.Run(test.current, func(t *testing.T) {
			t.Parallel()
			api := newLoggedInAPI(t, at(t, test.now))
			if err := api.fill(test.now); err != nil {
				t.Fatalf("fill: %v", err)
			}
			api.wantAnswer(http.MethodGet, "/api/closed-months", "", http.StatusOK, `{"closedThrough":"`+test.closed+`"}`)
			api.wantSampleShares(test.closed)
			api.wantSampleShares(test.open)
			api.wantShares(test.current, `{"shares":[]}`)
			api.wantCosts(test.current, `{"costs":[]}`)
			if totals := api.salesOn(test.yesterday); len(totals) == 0 {
				t.Errorf("no sales on %s", test.yesterday.Format(time.DateOnly))
			}
			var paid struct{ Corrections []struct{ AmountCents int64 } }
			api.get("/api/corrections/"+test.open, &paid)
			var billed struct{ Invoices []struct{ Month string } }
			api.get("/api/invoices", &billed)
			perMonth := map[string]int{}
			for _, invoice := range billed.Invoices {
				perMonth[invoice.Month]++
			}
			// Two renters each month, and in the open month also the wrong invoice and its credit note.
			if len(paid.Corrections) != 1 || len(billed.Invoices) != 6 || perMonth[test.closed] != 2 || perMonth[test.open] != 4 {
				t.Errorf("got corrections %v and invoices per month %v", paid.Corrections, perMonth)
			}
		})
	}
}

func TestSampleDataIsRefusedWhenTheDatabaseHasInventory(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-02-10T10:00:00+02:00"))
	api.saveItem(item1, `{"name":"Gel","kind":"lasts","count":1}`)

	if err := api.fill("2027-02-10T10:00:00+02:00"); !errors.Is(err, sample.ErrNotEmpty) {
		t.Fatalf("got %v, want ErrNotEmpty", err)
	}
	api.wantAnswer(http.MethodGet, "/api/workers", "", http.StatusOK, `{"workers":[]}`)
}

func TestSampleDataHasInventoryWithTwoLowItems(t *testing.T) {
	t.Parallel()
	const now = "2027-02-10T10:00:00+02:00"
	api := newLoggedInAPI(t, at(t, now))
	if err := api.fill(now); err != nil {
		t.Fatalf("fill: %v", err)
	}

	var answer struct {
		Items []struct {
			Name, Kind, Unit string
			Count            int
			Low              bool
		}
	}
	api.get("/api/inventory", &answer)
	api.wantMovementsAddUp()
	list := []string{}
	for _, item := range answer.Items {
		list = append(list, fmt.Sprintf("%s %s %d %s %t", item.Name, item.Kind, item.Count, item.Unit, item.Low))
	}
	want := []string{
		"Fake nails usedUp 2 pieces true", "Paper towels usedUp 4 pieces true",
		"Acetone usedUp 3 bottles false", "Gel polish usedUp 14 bottles false",
		"Scissors lasts 6 pieces false", "UV lamps lasts 3 pieces false",
	}
	if !slices.Equal(list, want) {
		t.Errorf("got %v, want %v", list, want)
	}
}

func TestSampleDataIsRefusedWhenTheDatabaseHasASupplier(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-02-10T10:00:00+02:00"))
	api.saveSupplier(supplier1, supplierBody("Tukku"))

	if err := api.fill("2027-02-10T10:00:00+02:00"); !errors.Is(err, sample.ErrNotEmpty) {
		t.Fatalf("got %v, want ErrNotEmpty", err)
	}
	api.wantAnswer(http.MethodGet, "/api/workers", "", http.StatusOK, `{"workers":[]}`)
}

func TestSampleDataHasSuppliersAndOrderDetails(t *testing.T) {
	t.Parallel()
	const now = "2027-02-10T10:00:00+02:00"
	api := newLoggedInAPI(t, at(t, now))
	if err := api.fill(now); err != nil {
		t.Fatalf("fill: %v", err)
	}

	var suppliers struct{ Suppliers []struct{ ID, Name string } }
	api.get("/api/suppliers", &suppliers)
	names := map[string]string{}
	for _, supplier := range suppliers.Suppliers {
		names[supplier.ID] = supplier.Name
	}
	var inventory struct {
		Items []struct {
			Name         string
			OrderDetails *struct{ SupplierID string }
		}
	}
	api.get("/api/inventory", &inventory)
	ordered := []string{}
	for _, item := range inventory.Items {
		if item.OrderDetails != nil {
			ordered = append(ordered, item.Name+" from "+names[item.OrderDetails.SupplierID])
		}
	}
	want := []string{
		"Fake nails from Example Nail Wholesale", "Acetone from Example Salon Supplies",
		"Gel polish from Example Nail Wholesale",
	}
	if len(names) != 2 || !slices.Equal(ordered, want) {
		t.Errorf("got suppliers %v and %v, want two and %v", names, ordered, want)
	}
}
