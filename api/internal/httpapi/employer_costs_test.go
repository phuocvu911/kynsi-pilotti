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
