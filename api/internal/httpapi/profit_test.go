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

// The costs without VAT are 800.00 € at 0 %, 100.01 € / 1.255 and 10.03 € / 1.135, together 888.53 €.
func TestProfitTakesOffTheCostsWithoutVAT(t *testing.T) {
	t.Parallel()
	api := newAPIWithProfitMonth(t)
	api.saveCost(cost1, `{"day":"2027-01-01","name":"Premises rent","amountCents":80000,"vatBasisPoints":0}`)
	api.saveCost(cost2, `{"day":"2027-01-12","name":"Gel","amountCents":10001,"vatBasisPoints":2550}`)
	api.saveCost(cost3, `{"day":"2027-01-31","name":"Coffee","amountCents":1003,"vatBasisPoints":1350}`)

	api.wantProfit("2027-01", `{"salesCents":36496,"rentCents":115000,"payCents":17314,"employerCostsCents":3463,`+
		`"costsCents":88853,"profitCents":41866,"missing":null}`)
}

// 1.04 € / 1.255 + 1.05 € / 1.135 is 1.7537… €. Rounding each cost on its own would give 1.76 €.
func TestProfitRoundsTheCostsOnce(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.saveCost(cost1, `{"day":"2027-01-05","name":"Gel","amountCents":104,"vatBasisPoints":2550}`)
	api.saveCost(cost2, `{"day":"2027-01-05","name":"Coffee","amountCents":105,"vatBasisPoints":1350}`)

	api.wantProfit("2027-01", `{"salesCents":0,"rentCents":0,"payCents":0,"employerCostsCents":0,`+
		`"costsCents":175,"profitCents":-175,"missing":null}`)
}

// Without a VAT rate on 10 January, neither sales nor shares can be calculated.
func TestProfitWithoutAVATRate(t *testing.T) {
	t.Parallel()
	api := newAPIWithRenters(t)
	api.addWorker("Minna", "employee")
	api.saveVATRate("2027-01-16", `{"basisPoints":1000}`)
	api.wantStatus(http.MethodDelete, "/api/vat-rates/2024-09-01", http.StatusNoContent)
	api.saveSplit("/api/splits/2027-01-01/3", `{"basisPoints":5000}`)
	api.saveSales("/api/sales/2027-01-20/3", `{"amountCents":10000}`)
	api.saveSales("/api/sales/2027-01-10/3", `{"amountCents":10000}`)
	api.wantStatusFor(http.MethodPost, "/api/invoices", `{"workerId":1,"month":"2027-01"}`, http.StatusCreated)
	api.saveCost(cost1, `{"day":"2027-01-05","name":"Gel","amountCents":1000,"vatBasisPoints":0}`)

	api.wantProfit("2027-01", `{"salesCents":null,"rentCents":50000,"payCents":null,"employerCostsCents":null,`+
		`"costsCents":1000,"profitCents":null,"missing":{"what":"vatRate","day":"2027-01-10"}}`)
}

// The day is the first one of anyone that has no percentage, although Minna comes first in the list.
func TestProfitWithoutAPercentage(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Minna", "employee")
	api.addWorker("Sofia", "employee")
	api.saveSales("/api/sales/2027-01-10/1", `{"amountCents":10000}`)
	api.saveSales("/api/sales/2027-01-05/2", `{"amountCents":10000}`)

	api.wantProfit("2027-01", `{"salesCents":15936,"rentCents":0,"payCents":null,"employerCostsCents":null,`+
		`"costsCents":0,"profitCents":null,"missing":{"what":"percentage","day":"2027-01-05"}}`)
}

func TestProfitWithoutAnEmployerCostRate(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Minna", "employee")
	api.saveSplit("/api/splits/2027-01-01/1", `{"basisPoints":5000}`)
	api.saveSales("/api/sales/2027-01-04/1", `{"amountCents":10000}`)
	api.wantStatus(http.MethodDelete, "/api/employer-cost-rates/2000-01-01", http.StatusNoContent)
	// It starts after the first day of the month, so it is not the month's rate yet.
	api.saveEmployerCostRate("2027-01-02", `{"basisPoints":2000}`)

	api.wantProfit("2027-01", `{"salesCents":7968,"rentCents":0,"payCents":3984,"employerCostsCents":null,`+
		`"costsCents":0,"profitCents":null,"missing":{"what":"employerCostRate","day":"2027-01-01"}}`)
}

// The owner is told about one missing number at a time: the VAT rate, then a percentage, then the employer costs.
func TestProfitNamesOneMissingNumberAtATime(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Minna", "employee")
	api.addWorker("Sofia", "employee")
	// Minna has no percentage, and on 6 January there is no VAT rate for Sofia.
	api.saveVATRate("2027-01-07", `{"basisPoints":2550}`)
	api.wantStatus(http.MethodDelete, "/api/vat-rates/2024-09-01", http.StatusNoContent)
	api.wantStatus(http.MethodDelete, "/api/employer-cost-rates/2000-01-01", http.StatusNoContent)
	api.saveSales("/api/sales/2027-01-08/1", `{"amountCents":10000}`)
	api.saveSales("/api/sales/2027-01-06/2", `{"amountCents":10000}`)

	api.wantProfit("2027-01", `{"salesCents":null,"rentCents":0,"payCents":null,"employerCostsCents":null,`+
		`"costsCents":0,"profitCents":null,"missing":{"what":"vatRate","day":"2027-01-06"}}`)

	api.saveVATRate("2027-01-01", `{"basisPoints":2550}`)
	api.wantProfit("2027-01", `{"salesCents":15936,"rentCents":0,"payCents":null,"employerCostsCents":null,`+
		`"costsCents":0,"profitCents":null,"missing":{"what":"percentage","day":"2027-01-06"}}`)
}

func TestCreditNoteTakesItsRentOffTheProfit(t *testing.T) {
	t.Parallel()
	api := newAPIWithRenters(t)
	api.wantStatusFor(http.MethodPost, "/api/invoices", `{"workerId":1,"month":"2027-01"}`, http.StatusCreated)
	api.wantStatusFor(http.MethodPost, "/api/invoices", `{"workerId":2,"month":"2027-01"}`, http.StatusCreated)
	api.wantStatusFor(http.MethodPost, "/api/invoices/1001/credit", "", http.StatusCreated)

	api.wantProfit("2027-01", `{"salesCents":0,"rentCents":65000,"payCents":0,"employerCostsCents":0,`+
		`"costsCents":0,"profitCents":65000,"missing":null}`)
}

// January stays as it was closed. February has only the correction, at January's rate and percentage.
func TestCorrectionCountsInTheProfitOfTheMonthItIsPaidIn(t *testing.T) {
	t.Parallel()
	api := newAPIWithClosedJanuary(t)
	api.saveCorrection(correction1, `{"workerId":1,"day":"2027-01-04","amountCents":2510}`)

	api.wantProfit("2027-02", `{"salesCents":2000,"rentCents":0,"payCents":1000,"employerCostsCents":200,`+
		`"costsCents":0,"profitCents":800,"missing":null}`)
	api.wantProfit("2027-01", `{"salesCents":7968,"rentCents":0,"payCents":3984,"employerCostsCents":797,`+
		`"costsCents":0,"profitCents":3187,"missing":null}`)
}

// Taking sales back also takes back pay and the employer costs on it.
func TestNegativeShareIsNegativePayInTheProfit(t *testing.T) {
	t.Parallel()
	api := newAPIWithClosedJanuary(t)
	api.saveCorrection(correction1, `{"workerId":1,"day":"2027-01-04","amountCents":-2510}`)

	api.wantProfit("2027-02", `{"salesCents":-2000,"rentCents":0,"payCents":-1000,"employerCostsCents":-200,`+
		`"costsCents":0,"profitCents":-800,"missing":null}`)
}

func TestProfitCanBeALoss(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Minna", "employee")
	api.saveSplit("/api/splits/2027-01-01/1", `{"basisPoints":6000}`)
	api.saveSales("/api/sales/2027-01-04/1", `{"amountCents":10000}`)
	api.saveCost(cost1, `{"day":"2027-01-01","name":"Premises rent","amountCents":80000,"vatBasisPoints":0}`)

	api.wantProfit("2027-01", `{"salesCents":7968,"rentCents":0,"payCents":4781,"employerCostsCents":956,`+
		`"costsCents":80000,"profitCents":-77769,"missing":null}`)
}

func TestProfitHasTheFirstAndLastDayOfTheMonth(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Minna", "employee")
	api.saveSplit("/api/splits/2026-12-01/1", `{"basisPoints":5000}`)
	api.saveSales("/api/sales/2026-12-31/1", `{"amountCents":50000}`)
	api.saveSales("/api/sales/2027-01-01/1", `{"amountCents":10000}`)
	api.saveSales("/api/sales/2027-01-31/1", `{"amountCents":10000}`)
	api.saveSales("/api/sales/2027-02-01/1", `{"amountCents":70000}`)
	api.saveCost(cost1, `{"day":"2026-12-31","name":"Gel","amountCents":5000,"vatBasisPoints":0}`)
	api.saveCost(cost2, `{"day":"2027-01-01","name":"Gel","amountCents":1000,"vatBasisPoints":0}`)
	api.saveCost(cost3, `{"day":"2027-01-31","name":"Gel","amountCents":2000,"vatBasisPoints":0}`)
	api.saveCost(cost4, `{"day":"2027-02-01","name":"Gel","amountCents":7000,"vatBasisPoints":0}`)

	api.wantProfit("2027-01", `{"salesCents":15936,"rentCents":0,"payCents":7968,"employerCostsCents":1594,`+
		`"costsCents":3000,"profitCents":3374,"missing":null}`)
}

// The rate on the first day counts for the whole month's pay.
func TestEmployerCostRateChangedInTheMiddleOfAMonthAppliesFromTheNext(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Minna", "employee")
	api.saveSplit("/api/splits/2027-01-01/1", `{"basisPoints":5000}`)
	api.saveSales("/api/sales/2027-01-20/1", `{"amountCents":10000}`)
	api.saveSales("/api/sales/2027-02-01/1", `{"amountCents":10000}`)
	api.saveEmployerCostRate("2027-01-16", `{"basisPoints":3000}`)

	api.wantProfit("2027-01", `{"salesCents":7968,"rentCents":0,"payCents":3984,"employerCostsCents":797,`+
		`"costsCents":0,"profitCents":3187,"missing":null}`)
	api.wantProfit("2027-02", `{"salesCents":7968,"rentCents":0,"payCents":3984,"employerCostsCents":1195,`+
		`"costsCents":0,"profitCents":2789,"missing":null}`)
}

// The rate changes only the estimate, not what was paid, so a closed month doesn't lock it.
func TestClosedMonthDoesNotLockTheEmployerCostRate(t *testing.T) {
	t.Parallel()
	api := newAPIWithClosedJanuary(t)
	api.saveEmployerCostRate("2027-01-01", `{"basisPoints":3000}`)

	api.wantProfit("2027-01", `{"salesCents":7968,"rentCents":0,"payCents":3984,"employerCostsCents":1195,`+
		`"costsCents":0,"profitCents":2789,"missing":null}`)
	api.wantStatus(http.MethodDelete, "/api/employer-cost-rates/2027-01-01", http.StatusNoContent)
	api.wantProfit("2027-01", `{"salesCents":7968,"rentCents":0,"payCents":3984,"employerCostsCents":797,`+
		`"costsCents":0,"profitCents":3187,"missing":null}`)
}

// The rate is the last thing read, so holding it back lets the sales change in the middle of the estimate.
func TestProfitDoesNotMixAChangeIntoItsReads(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Minna", "employee")
	api.saveSplit("/api/splits/2027-01-01/1", `{"basisPoints":5000}`)
	api.saveSales("/api/sales/2027-01-04/1", `{"amountCents":10000}`)
	change, err := api.pool.Begin(t.Context())
	if err != nil {
		t.Fatalf("begin: %v", err)
	}
	defer func() { _ = change.Rollback(t.Context()) }()
	if _, err := change.Exec(t.Context(), "LOCK TABLE employer_cost_rates IN ACCESS EXCLUSIVE MODE"); err != nil {
		t.Fatalf("lock the rates: %v", err)
	}

	answers := api.doWaiting(change, http.MethodGet, "/api/profit/2027-01", "")
	for _, query := range []string{
		"UPDATE employer_cost_rates SET basis_points = 3000",
		"UPDATE sales SET amount_cents = 20000",
	} {
		if _, err := change.Exec(t.Context(), query); err != nil {
			t.Fatalf("change: %v", err)
		}
	}
	if err := change.Commit(t.Context()); err != nil {
		t.Fatalf("commit: %v", err)
	}

	const before = `{"salesCents":7968,"rentCents":0,"payCents":3984,"employerCostsCents":797,` +
		`"costsCents":0,"profitCents":3187,"missing":null}`
	if got := <-answers; got.status != http.StatusOK || got.body != before {
		t.Errorf("got %d %s\nwant 200 %s", got.status, got.body, before)
	}
	api.wantProfit("2027-01", `{"salesCents":15936,"rentCents":0,"payCents":7968,"employerCostsCents":2390,`+
		`"costsCents":0,"profitCents":5578,"missing":null}`)
}

// The rate is named for the month asked, even when nothing needs it yet.
func TestEmptyMonthWithoutAnEmployerCostRate(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.wantStatus(http.MethodDelete, "/api/employer-cost-rates/2000-01-01", http.StatusNoContent)

	api.wantProfit("2027-03", `{"salesCents":0,"rentCents":0,"payCents":0,"employerCostsCents":null,`+
		`"costsCents":0,"profitCents":null,"missing":{"what":"employerCostRate","day":"2027-03-01"}}`)
}
