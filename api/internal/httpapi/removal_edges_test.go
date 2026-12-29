package httpapi_test

import (
	"net/http"
	"strings"
	"testing"
)

// Sold on 10 January 2027, closed, and corrected for a day without sales of its own.
func newAPIWithACorrectedDay(t *testing.T) *testAPI {
	t.Helper()
	api := newLoggedInAPI(t, at(t, "2027-02-03T10:00:00+02:00"))
	api.addWorker("Minna", "employee")
	api.saveSplit("/api/splits/2027-01-01/1", `{"basisPoints":5000}`)
	api.saveSales("/api/sales/2027-01-10/1", `{"amountCents":10000}`)
	api.wantStatusFor(http.MethodPut, "/api/closed-months/2027-01", closing(3984), http.StatusNoContent)
	api.wantStatusFor(http.MethodPut, "/api/corrections/"+minnasCorrection,
		`{"workerId":1,"day":"2027-01-20","amountCents":2000}`, http.StatusNoContent)
	return api
}

func TestLastDayIsNotBeforeACorrectedDay(t *testing.T) {
	t.Parallel()
	api := newAPIWithACorrectedDay(t)
	api.wantAnswer(http.MethodPut, "/api/workers/1/last-day", `{"lastDay":"2027-01-19"}`, http.StatusConflict,
		`{"error":"the last day can't be before their latest sale","latestSale":"2027-01-20"}`)
	api.removeWorkers("2027-01-20", "1")
}

func TestRecordHasAMonthWithOnlyACorrection(t *testing.T) {
	t.Parallel()
	api := newAPIWithACorrectedDay(t)
	_, body := api.do(http.MethodGet, "/api/workers/1/record", "")
	// 20 € / 1.255 = 15.94 €, and half of it is 7.97 €.
	want := `{"month":"2027-02","closed":false,"workerId":1,"salesCents":0,"correctionCents":2000,"salesWithoutVatCents":1594,"shareCents":797,"missing":null}`
	if !strings.Contains(body, want) {
		t.Errorf("record: got %s, want the month %s", body, want)
	}
}
