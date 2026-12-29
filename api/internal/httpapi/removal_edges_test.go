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

func TestADayEnteredByMistakeAndSetToNothingDoesNotHoldTheLastDay(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-02-03T10:00:00+02:00"))
	api.addWorker("Minna", "employee")
	api.saveSales("/api/sales/2027-01-20/1", `{"amountCents":1000}`)
	api.saveSales("/api/sales/2027-01-20/1", `{"amountCents":0}`)

	api.removeWorkers("2027-01-10", "1")
}

// Without a percentage, which can't be set from after the last day, the nothing that is left must
// not count as something to share.
func TestNothingSoldAfterTheLastDayDoesNotHoldAMonthOpen(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-04-03T10:00:00+03:00"))
	api.addWorker("Minna", "employee")
	api.saveSales("/api/sales/2027-02-02/1", `{"amountCents":0}`)
	api.removeWorkers("2027-01-31", "1")

	api.wantShares("2027-02", `{"shares":[]}`)
	api.wantStatusFor(http.MethodPut, "/api/closed-months/2027-02", closing(), http.StatusNoContent)
}

func TestLastDayIsNotBeforeAMonthAlreadyInvoiced(t *testing.T) {
	t.Parallel()
	api := newAPIWithRenters(t)
	api.wantStatusFor(http.MethodPost, "/api/invoices", `{"workerId":1,"month":"2027-01"}`, http.StatusCreated)

	// 2026 typed for 2027.
	api.wantAnswer(http.MethodPut, "/api/workers/1/last-day", `{"lastDay":"2026-01-15"}`, http.StatusConflict,
		`{"error":"the last day can't be before the month of their latest invoice","invoicedMonth":"2027-01"}`)
	api.wantAnswer(http.MethodPut, "/api/workers/1/last-day", `{"lastDay":"2026-12-31"}`, http.StatusConflict,
		`{"error":"the last day can't be before the month of their latest invoice","invoicedMonth":"2027-01"}`)
	api.removeWorkers("2027-01-01", "1")
}

func TestInvoicesCreditedOrBilledAheadDoNotHoldTheLastDay(t *testing.T) {
	t.Parallel()
	api := newAPIWithRenters(t)
	// 1001 is for January and credited as 1002. 1003 is billed ahead.
	api.wantStatusFor(http.MethodPost, "/api/invoices", `{"workerId":1,"month":"2027-01"}`, http.StatusCreated)
	api.wantStatusFor(http.MethodPost, "/api/invoices/1001/credit", "", http.StatusCreated)
	api.wantStatusFor(http.MethodPost, "/api/invoices", `{"workerId":1,"month":"2027-02"}`, http.StatusCreated)

	api.removeWorkers("2026-12-31", "1")
}

func TestNothingOfARemovedWorkerIsDeleted(t *testing.T) {
	t.Parallel()
	api := newAPIWithACorrectedDay(t)
	api.removeWorkers("2027-02-03", "1")
	const kept = `{"error":"they have been removed, so nothing of theirs can be deleted"}`

	api.wantAnswer(http.MethodDelete, "/api/splits/2027-01-01/1", "", http.StatusConflict, kept)
	api.wantAnswer(http.MethodDelete, "/api/corrections/"+minnasCorrection, "", http.StatusConflict, kept)

	_, record := api.do(http.MethodGet, "/api/workers/1/record", "")
	for _, id := range []string{`"basisPoints":5000`, minnasCorrection} {
		if !strings.Contains(record, id) {
			t.Errorf("record: got %s, want it to keep %s", record, id)
		}
	}
}
