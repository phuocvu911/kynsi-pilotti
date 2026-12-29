package httpapi_test

import (
	"net/http"
	"testing"
)

const (
	correction1 = "/api/corrections/0b0e8a5c-5d0f-4c8e-9a51-0d6f0c0a0001"
	correction2 = "/api/corrections/0b0e8a5c-5d0f-4c8e-9a51-0d6f0c0a0002"
)

// newAPIWithClosedJanuary has €100.00 of sales at 50% in January, which is closed, and 60% from February.
func newAPIWithClosedJanuary(t *testing.T) *testAPI {
	t.Helper()
	api := newLoggedInAPI(t, at(t, "2027-03-03T10:00:00+02:00"))
	api.addWorker("Minna", "employee")
	api.addWorker("Anh", "chair_renter")
	api.saveSplit("/api/splits/2027-01-04/1", `{"basisPoints":5000}`)
	api.saveSplit("/api/splits/2027-02-01/1", `{"basisPoints":6000}`)
	api.saveSales("/api/sales/2027-01-04/1", `{"amountCents":10000}`)
	api.wantStatusFor(http.MethodPut, "/api/closed-months/2027-01", closing(3984), http.StatusNoContent)
	return api
}

func (a *testAPI) saveCorrection(path, body string) {
	a.t.Helper()
	if status, answer := a.do(http.MethodPut, path, body); status != http.StatusNoContent {
		a.t.Fatalf("save %s to %s: got %d %s, want 204", body, path, status, answer)
	}
}

func TestCorrectionIsPaidInTheFirstOpenMonth(t *testing.T) {
	t.Parallel()
	api := newAPIWithClosedJanuary(t)
	const january = `{"shares":[{"workerId":1,"salesCents":10000,"correctionCents":0,"salesWithoutVatCents":7968,"shareCents":3984,"missing":null}]}`
	api.wantShares("2027-01", january)
	api.saveVATRate("2027-02-01", `{"basisPoints":0}`)

	// €25.10 with VAT is €20.00 without, and January's 50% of that is €10.00.
	const more = `{"workerId":1,"day":"2027-01-04","amountCents":2510}`
	api.saveCorrection(correction1, more)
	api.wantShares("2027-01", january)
	api.wantShares("2027-02", `{"shares":[{"workerId":1,"salesCents":0,"correctionCents":2510,"salesWithoutVatCents":2000,"shareCents":1000,"missing":null}]}`)
	api.wantShares("2027-03", `{"shares":[]}`)

	// February's own sales use its own 60% and its VAT rate of 0%.
	api.saveSales("/api/sales/2027-02-02/1", `{"amountCents":10000}`)
	const both = `{"shares":[{"workerId":1,"salesCents":10000,"correctionCents":2510,"salesWithoutVatCents":12000,"shareCents":7000,"missing":null}]}`
	api.wantShares("2027-02", both)
	// Sending it again after a lost answer must not pay it twice.
	api.saveCorrection(correction1, more)
	api.wantShares("2027-02", both)
	api.wantAnswer(http.MethodGet, "/api/corrections/2027-02", "", http.StatusOK,
		`{"corrections":[{"id":"0b0e8a5c-5d0f-4c8e-9a51-0d6f0c0a0001","workerId":1,"day":"2027-01-04","amountCents":2510}]}`)
	api.wantAnswer(http.MethodGet, "/api/corrections/2027-01", "", http.StatusOK, `{"corrections":[]}`)

	api.wantStatus(http.MethodDelete, correction1, http.StatusNoContent)
	api.wantStatus(http.MethodDelete, correction1, http.StatusNotFound)
	api.wantShares("2027-02", `{"shares":[{"workerId":1,"salesCents":10000,"correctionCents":0,"salesWithoutVatCents":10000,"shareCents":6000,"missing":null}]}`)
}

func TestCorrectionCanTakeSalesBack(t *testing.T) {
	t.Parallel()
	api := newAPIWithClosedJanuary(t)
	api.saveCorrection(correction1, `{"workerId":1,"day":"2027-01-04","amountCents":-2510}`)
	api.wantShares("2027-02", `{"shares":[{"workerId":1,"salesCents":0,"correctionCents":-2510,"salesWithoutVatCents":-2000,"shareCents":-1000,"missing":null}]}`)

	const tooMuch = `{"error":"the corrections take back more than was sold that day"}`
	api.wantAnswer(http.MethodPut, correction2, `{"workerId":1,"day":"2027-01-04","amountCents":-7491}`, http.StatusConflict, tooMuch)
	api.saveCorrection(correction2, `{"workerId":1,"day":"2027-01-04","amountCents":-7490}`)
	api.saveCorrection(correction2, `{"workerId":1,"day":"2027-01-04","amountCents":-7490}`)
	api.wantShares("2027-02", `{"shares":[{"workerId":1,"salesCents":0,"correctionCents":-10000,"salesWithoutVatCents":-7968,"shareCents":-3984,"missing":null}]}`)
}

func TestLimitHoldsWhenACorrectionIsDeleted(t *testing.T) {
	t.Parallel()
	api := newAPIWithClosedJanuary(t)
	api.saveCorrection(correction1, `{"workerId":1,"day":"2027-01-04","amountCents":5000}`)
	api.saveCorrection(correction2, `{"workerId":1,"day":"2027-01-04","amountCents":-15000}`)
	api.wantAnswer(http.MethodDelete, correction1, "", http.StatusConflict,
		`{"error":"the corrections take back more than was sold that day"}`)
	api.wantShares("2027-02", `{"shares":[{"workerId":1,"salesCents":0,"correctionCents":-10000,"salesWithoutVatCents":-7968,"shareCents":-3984,"missing":null}]}`)
	api.wantStatus(http.MethodDelete, correction2, http.StatusNoContent)
	api.wantStatus(http.MethodDelete, correction1, http.StatusNoContent)
}

// Another day's or employee's corrections must not make room for taking more back.
func TestLimitIsForOneEmployeeAndDay(t *testing.T) {
	t.Parallel()
	api := newAPIWithClosedJanuary(t)
	api.addWorker("Sofia", "employee")
	api.saveCorrection(correction1, `{"workerId":1,"day":"2027-01-05","amountCents":5000}`)
	api.wantStatusFor(http.MethodPut, correction2, `{"workerId":1,"day":"2027-01-04","amountCents":-10001}`, http.StatusConflict)
	api.wantStatusFor(http.MethodPut, correction2, `{"workerId":1,"day":"2027-01-05","amountCents":-5001}`, http.StatusConflict)
	api.wantStatusFor(http.MethodPut, correction2, `{"workerId":1,"day":"2027-01-05","amountCents":-5000}`, http.StatusNoContent)
}

func TestLimitLeavesOutOtherEmployees(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-03-03T10:00:00+02:00"))
	api.addWorker("Minna", "employee")
	api.addWorker("Sofia", "employee")
	for _, id := range []string{"1", "2"} {
		api.saveSplit("/api/splits/2027-01-01/"+id, `{"basisPoints":5000}`)
		api.saveSales("/api/sales/2027-01-04/"+id, `{"amountCents":10000}`)
	}
	api.wantStatusFor(http.MethodPut, "/api/closed-months/2027-01", closing(3984, 3984), http.StatusNoContent)
	api.saveCorrection(correction1, `{"workerId":2,"day":"2027-01-04","amountCents":5000}`)

	api.wantStatusFor(http.MethodPut, correction2, `{"workerId":1,"day":"2027-01-04","amountCents":-10001}`, http.StatusConflict)
	api.wantStatusFor(http.MethodPut, correction2, `{"workerId":1,"day":"2027-01-04","amountCents":-10000}`, http.StatusNoContent)
}

func TestSavedCorrectionCannotBeReplaced(t *testing.T) {
	t.Parallel()
	api := newAPIWithClosedJanuary(t)
	api.addWorker("Sofia", "employee")
	api.saveCorrection(correction1, `{"workerId":1,"day":"2027-01-04","amountCents":2510}`)
	for _, body := range []string{
		`{"workerId":1,"day":"2027-01-04","amountCents":2511}`,
		`{"workerId":1,"day":"2027-01-05","amountCents":2510}`,
		`{"workerId":3,"day":"2027-01-04","amountCents":2510}`,
	} {
		api.wantAnswer(http.MethodPut, correction1, body, http.StatusConflict, `{"error":"another correction has that id"}`)
	}
	// Two equal corrections with their own ids both count.
	api.saveCorrection(correction2, `{"workerId":1,"day":"2027-01-04","amountCents":2510}`)
	api.wantShares("2027-02", `{"shares":[{"workerId":1,"salesCents":0,"correctionCents":5020,"salesWithoutVatCents":4000,"shareCents":2000,"missing":null}]}`)
}

func TestCorrectionsTakeTurns(t *testing.T) {
	t.Parallel()
	api := newAPIWithClosedJanuary(t)
	other, err := api.pool.Begin(t.Context())
	if err != nil {
		t.Fatalf("begin: %v", err)
	}
	defer func() { _ = other.Rollback(t.Context()) }()
	for _, query := range []string{
		"LOCK TABLE closed_months IN SHARE ROW EXCLUSIVE MODE",
		"INSERT INTO corrections VALUES ('0b0e8a5c-5d0f-4c8e-9a51-0d6f0c0a0002', 1, '2027-01-04', -10000, '2027-02-01')",
	} {
		if _, err := other.Exec(t.Context(), query); err != nil {
			t.Fatalf("save the other correction: %v", err)
		}
	}
	answers := api.doWaiting(other, http.MethodPut, correction1, `{"workerId":1,"day":"2027-01-04","amountCents":-10000}`)
	if err := other.Commit(t.Context()); err != nil {
		t.Fatalf("commit: %v", err)
	}
	if got := (<-answers).status; got != http.StatusConflict {
		t.Errorf("take the sales back twice: got %d, want 409", got)
	}
}

func (a *testAPI) wantStatusFor(method, path, body string, want int) {
	a.t.Helper()
	if status, answer := a.do(method, path, body); status != want {
		a.t.Errorf("%s %s %s: got %d %s, want %d", method, path, body, status, answer, want)
	}
}

func TestCorrectionsThatMakeNoSenseAreRefused(t *testing.T) {
	t.Parallel()
	api := newAPIWithClosedJanuary(t)
	for body, want := range map[string]int{
		`{"workerId":1,"day":"2027-01-04","amountCents":0}`:                    http.StatusBadRequest,
		`{"workerId":1,"day":"2027-01-04","amountCents":10000001}`:             http.StatusBadRequest,
		`{"workerId":1,"day":"2027-01-04","amountCents":-10000001}`:            http.StatusBadRequest,
		`{"workerId":1,"day":"2027-01-04","amountCents":-9223372036854775808}`: http.StatusBadRequest,
		`{"workerId":1,"day":"2027-01-32","amountCents":100}`:                  http.StatusBadRequest,
		`{"workerId":1,"day":"2027-01-04"}`:                                    http.StatusBadRequest,
		`{"workerId":2,"day":"2027-01-04","amountCents":100}`:                  http.StatusNotFound,
		`{"workerId":3,"day":"2027-01-04","amountCents":100}`:                  http.StatusNotFound,
		// February is open, so its sales can be changed themselves.
		`{"workerId":1,"day":"2027-02-01","amountCents":100}`: http.StatusConflict,
		// It has no percentage, and a closed month can't get one any more.
		`{"workerId":1,"day":"2027-01-03","amountCents":100}`: http.StatusConflict,
	} {
		if status, answer := api.do(http.MethodPut, correction1, body); status != want {
			t.Errorf("save %s: got %d %s, want %d", body, status, answer, want)
		}
	}
	api.wantStatus(http.MethodDelete, "/api/corrections/1", http.StatusNotFound)
	api.wantStatus(http.MethodGet, "/api/corrections/2027-13", http.StatusBadRequest)
	api.wantShares("2027-02", `{"shares":[]}`)
}

func TestCorrectionIsLockedOnceItsMonthIsClosed(t *testing.T) {
	t.Parallel()
	api := newAPIWithClosedJanuary(t)
	api.saveCorrection(correction1, `{"workerId":1,"day":"2027-01-04","amountCents":2510}`)

	// February has no sales of its own, but its correction still has to be paid.
	late := newLoggedInAPISharing(t, api, "2027-04-03T10:00:00+03:00")
	late.wantAnswer(http.MethodPut, "/api/closed-months/2027-03", closing(), http.StatusConflict,
		`{"closeFirst":"2027-02","error":"an earlier month with sales is still open"}`)
	late.wantStatusFor(http.MethodPut, "/api/closed-months/2027-02", closing(1000), http.StatusNoContent)

	late.wantAnswer(http.MethodDelete, correction1, "", http.StatusConflict, isClosed)
	// Sent again after a lost answer. A refusal would make the owner enter it a second time.
	late.saveCorrection(correction1, `{"workerId":1,"day":"2027-01-04","amountCents":2510}`)
	late.saveCorrection(correction2, `{"workerId":1,"day":"2027-01-04","amountCents":1255}`)
	late.wantShares("2027-02", `{"shares":[{"workerId":1,"salesCents":0,"correctionCents":2510,"salesWithoutVatCents":2000,"shareCents":1000,"missing":null}]}`)
	late.wantShares("2027-03", `{"shares":[{"workerId":1,"salesCents":0,"correctionCents":1255,"salesWithoutVatCents":1000,"shareCents":500,"missing":null}]}`)
}

func TestHalfACentTakenBackIsRoundedUpToo(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-03-03T10:00:00+02:00"))
	api.addWorker("Minna", "employee")
	api.saveVATRate("2027-01-01", `{"basisPoints":0}`)
	api.saveSplit("/api/splits/2027-01-01/1", `{"basisPoints":5000}`)
	api.saveSales("/api/sales/2027-01-04/1", `{"amountCents":4001}`)
	api.wantStatusFor(http.MethodPut, "/api/closed-months/2027-01", closing(2001), http.StatusNoContent)
	api.saveCorrection(correction1, `{"workerId":1,"day":"2027-01-04","amountCents":-4001}`)

	// -20.005 is rounded to -20.00.
	api.wantShares("2027-02", `{"shares":[{"workerId":1,"salesCents":0,"correctionCents":-4001,"salesWithoutVatCents":-4001,"shareCents":-2000,"missing":null}]}`)
}
