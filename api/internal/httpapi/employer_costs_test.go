package httpapi_test

import (
	"net/http"
	"testing"
)

func (a *testAPI) wantEmployerCostRates(want string) {
	a.t.Helper()
	a.wantAnswer(http.MethodGet, "/api/employer-cost-rates", "", http.StatusOK, want)
}

// The 20 % that docs/plan.md assumes.
func TestEmployerCostsStartAtTwentyPercent(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.wantEmployerCostRates(`{"employerCostRates":[{"from":"2000-01-01","basisPoints":2000}]}`)
}

func (a *testAPI) saveEmployerCostRate(day, body string) {
	a.t.Helper()
	a.wantStatusFor(http.MethodPut, "/api/employer-cost-rates/"+day, body, http.StatusNoContent)
}

func TestOwnerChangesTheEmployerCostRate(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.saveEmployerCostRate("2027-03-01", `{"basisPoints":2500}`)
	api.saveEmployerCostRate("2027-02-01", `{"basisPoints":0}`)
	api.saveEmployerCostRate("2027-02-01", `{"basisPoints":10000}`)
	api.wantEmployerCostRates(`{"employerCostRates":[{"from":"2000-01-01","basisPoints":2000},` +
		`{"from":"2027-02-01","basisPoints":10000},{"from":"2027-03-01","basisPoints":2500}]}`)

	api.wantStatus(http.MethodDelete, "/api/employer-cost-rates/2027-02-01", http.StatusNoContent)
	api.wantEmployerCostRates(`{"employerCostRates":[{"from":"2000-01-01","basisPoints":2000},` +
		`{"from":"2027-03-01","basisPoints":2500}]}`)
}

func TestInvalidEmployerCostRateIsRefused(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	const (
		path    = "/api/employer-cost-rates/2027-02-01"
		badDay  = `{"error":"write the day as YYYY-MM-DD"}`
		badRate = `{"error":"the employer cost rate must be 0 to 10000 basis points"}`
		badJSON = `{"error":"send basisPoints as JSON, in whole hundredths of a percent"}`
	)
	for _, refused := range []struct{ body, want string }{
		{`{"basisPoints":-1}`, badRate},
		{`{"basisPoints":10001}`, badRate},
		{`{"basisPoints":20.5}`, badJSON},
		{`{}`, badJSON},
	} {
		api.wantAnswer(http.MethodPut, path, refused.body, http.StatusBadRequest, refused.want)
	}
	api.wantAnswer(http.MethodPut, "/api/employer-cost-rates/2027-02-29", `{"basisPoints":2000}`, http.StatusBadRequest, badDay)
	api.wantAnswer(http.MethodDelete, "/api/employer-cost-rates/1.2.2027", "", http.StatusBadRequest, badDay)
	api.wantAnswer(http.MethodDelete, path, "", http.StatusNotFound, `{"error":"no employer cost rate starts on that day"}`)
	api.wantEmployerCostRates(`{"employerCostRates":[{"from":"2000-01-01","basisPoints":2000}]}`)
}
