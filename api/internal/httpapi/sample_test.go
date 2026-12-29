package httpapi_test

import (
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"testing"
	"time"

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
