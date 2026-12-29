package httpapi_test

import (
	"net/http"
	"testing"
)

const (
	cost1ID = "0b0e8a5c-5d0f-4c8e-9a51-0d6f0c0b0001"
	cost2ID = "0b0e8a5c-5d0f-4c8e-9a51-0d6f0c0b0002"
	cost3ID = "0b0e8a5c-5d0f-4c8e-9a51-0d6f0c0b0003"
	cost4ID = "0b0e8a5c-5d0f-4c8e-9a51-0d6f0c0b0004"
	cost5ID = "0b0e8a5c-5d0f-4c8e-9a51-0d6f0c0b0005"
	cost1   = "/api/costs/" + cost1ID
	cost2   = "/api/costs/" + cost2ID
	cost3   = "/api/costs/" + cost3ID
	cost4   = "/api/costs/" + cost4ID
	cost5   = "/api/costs/" + cost5ID
)

func (a *testAPI) saveCost(path, body string) {
	a.t.Helper()
	if status, answer := a.do(http.MethodPut, path, body); status != http.StatusNoContent {
		a.t.Fatalf("save %s to %s: got %d %s, want 204", body, path, status, answer)
	}
}

func (a *testAPI) wantCosts(month, want string) {
	a.t.Helper()
	a.wantAnswer(http.MethodGet, "/api/costs/"+month, "", http.StatusOK, want)
}

func TestCostsAreListedByMonth(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.wantCosts("2027-02", `{"costs":[]}`)

	api.saveCost(cost1, `{"day":"2027-01-31","name":"Gel","amountCents":1000,"vatBasisPoints":2550}`)
	api.saveCost(cost2, `{"day":"2027-02-01","name":"  Premises rent ","amountCents":80000,"vatBasisPoints":0}`)
	api.saveCost(cost3, `{"day":"2027-02-28","name":"Phone bill","amountCents":2990,"vatBasisPoints":2550}`)
	api.saveCost(cost4, `{"day":"2027-03-01","name":"Gel","amountCents":1000,"vatBasisPoints":2550}`)

	api.wantCosts("2027-02", `{"costs":[`+
		`{"id":"`+cost2ID+`","day":"2027-02-01","name":"Premises rent","amountCents":80000,"vatBasisPoints":0},`+
		`{"id":"`+cost3ID+`","day":"2027-02-28","name":"Phone bill","amountCents":2990,"vatBasisPoints":2550}]}`)
	api.wantAnswer(http.MethodGet, "/api/costs/2027-13", "", http.StatusBadRequest, `{"error":"write the month as YYYY-MM"}`)
}

func TestCostsAreInOrderOfDayThenName(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	// Ö is last in Finnish, and capital letters don't come first.
	api.saveCost(cost1, `{"day":"2027-02-02","name":"Acetone","amountCents":100,"vatBasisPoints":0}`)
	api.saveCost(cost2, `{"day":"2027-02-01","name":"Öljy","amountCents":100,"vatBasisPoints":0}`)
	api.saveCost(cost5, `{"day":"2027-02-01","name":"gel","amountCents":100,"vatBasisPoints":0}`)
	api.saveCost(cost4, `{"day":"2027-02-01","name":"Water","amountCents":100,"vatBasisPoints":0}`)
	api.saveCost(cost3, `{"day":"2027-02-01","name":"gel","amountCents":200,"vatBasisPoints":0}`)

	api.wantCosts("2027-02", `{"costs":[`+
		`{"id":"`+cost3ID+`","day":"2027-02-01","name":"gel","amountCents":200,"vatBasisPoints":0},`+
		`{"id":"`+cost5ID+`","day":"2027-02-01","name":"gel","amountCents":100,"vatBasisPoints":0},`+
		`{"id":"`+cost4ID+`","day":"2027-02-01","name":"Water","amountCents":100,"vatBasisPoints":0},`+
		`{"id":"`+cost2ID+`","day":"2027-02-01","name":"Öljy","amountCents":100,"vatBasisPoints":0},`+
		`{"id":"`+cost1ID+`","day":"2027-02-02","name":"Acetone","amountCents":100,"vatBasisPoints":0}]}`)
}

func TestSavingACostAgainReplacesIt(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.saveCost(cost1, `{"day":"2027-02-01","name":"Gel","amountCents":1000,"vatBasisPoints":2550}`)
	api.saveCost(cost2, `{"day":"2027-02-01","name":"Gel","amountCents":1000,"vatBasisPoints":2550}`)

	const corrected = `{"day":"2027-02-02","name":"Gel polish","amountCents":1200,"vatBasisPoints":1400}`
	api.saveCost(cost1, corrected)
	// Sending it again after a lost answer must not add it twice.
	api.saveCost(cost1, corrected)
	api.wantCosts("2027-02", `{"costs":[`+
		`{"id":"`+cost2ID+`","day":"2027-02-01","name":"Gel","amountCents":1000,"vatBasisPoints":2550},`+
		`{"id":"`+cost1ID+`","day":"2027-02-02","name":"Gel polish","amountCents":1200,"vatBasisPoints":1400}]}`)

	api.saveCost(cost1, `{"day":"2027-03-05","name":"Gel polish","amountCents":1200,"vatBasisPoints":1400}`)
	api.wantCosts("2027-02", `{"costs":[{"id":"`+cost2ID+`","day":"2027-02-01","name":"Gel","amountCents":1000,"vatBasisPoints":2550}]}`)
	api.wantCosts("2027-03", `{"costs":[{"id":"`+cost1ID+`","day":"2027-03-05","name":"Gel polish","amountCents":1200,"vatBasisPoints":1400}]}`)
}

func TestCostIsDeleted(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.saveCost(cost1, `{"day":"2027-02-01","name":"Gel","amountCents":1000,"vatBasisPoints":2550}`)
	api.saveCost(cost2, `{"day":"2027-02-01","name":"Rent","amountCents":80000,"vatBasisPoints":0}`)

	api.wantStatus(http.MethodDelete, cost1, http.StatusNoContent)
	const noCost = `{"error":"there is no such cost"}`
	api.wantAnswer(http.MethodDelete, cost1, "", http.StatusNotFound, noCost)
	api.wantAnswer(http.MethodDelete, "/api/costs/1", "", http.StatusNotFound, noCost)
	api.wantCosts("2027-02", `{"costs":[{"id":"`+cost2ID+`","day":"2027-02-01","name":"Rent","amountCents":80000,"vatBasisPoints":0}]}`)
}
