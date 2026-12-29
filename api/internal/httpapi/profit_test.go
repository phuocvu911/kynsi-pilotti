package httpapi_test

import (
	"net/http"
	"testing"
)

func (a *testAPI) wantProfit(month, want string) {
	a.t.Helper()
	a.wantAnswer(http.MethodGet, "/api/profit/"+month, "", http.StatusOK, want)
}

// newAPIWithProfitMonth has January 2027 with Minna at 50 %, Sofia at 45 %, and both renters' invoices.
func newAPIWithProfitMonth(t *testing.T) *testAPI {
	t.Helper()
	api := newAPIWithRenters(t)
	api.addWorker("Minna", "employee")
	api.addWorker("Sofia", "employee")
	api.saveSplit("/api/splits/2027-01-01/3", `{"basisPoints":5000}`)
	api.saveSplit("/api/splits/2027-01-01/4", `{"basisPoints":4500}`)
	api.saveSales("/api/sales/2027-01-01/3", `{"amountCents":10000}`)
	api.saveSales("/api/sales/2027-01-31/3", `{"amountCents":12346}`)
	api.saveSales("/api/sales/2027-01-15/4", `{"amountCents":23456}`)
	api.wantStatusFor(http.MethodPost, "/api/invoices", `{"workerId":1,"month":"2027-01"}`, http.StatusCreated)
	api.wantStatusFor(http.MethodPost, "/api/invoices", `{"workerId":2,"month":"2027-01"}`, http.StatusCreated)
	return api
}

// The expected amounts here and below were worked out with exact fractions, outside this code.
// 458.02 € of sales at 25.5 % VAT are 364.96 € without it. The shares are 89.03 € and 84.11 €, together
// 173.14 € (rounded together they would be 173.13 €), and 20 % of that is 34.63 €.
func TestProfitOfAMonth(t *testing.T) {
	t.Parallel()
	api := newAPIWithProfitMonth(t)
	api.wantProfit("2027-01", `{"salesCents":36496,"rentCents":115000,"payCents":17314,"employerCostsCents":3463,`+
		`"costsCents":0,"profitCents":130719,"missing":null}`)
}

func TestProfitOfAnEmptyMonthIsZero(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.wantProfit("2027-01", `{"salesCents":0,"rentCents":0,"payCents":0,"employerCostsCents":0,`+
		`"costsCents":0,"profitCents":0,"missing":null}`)
	api.wantAnswer(http.MethodGet, "/api/profit/2027-13", "", http.StatusBadRequest, `{"error":"write the month as YYYY-MM"}`)
}
