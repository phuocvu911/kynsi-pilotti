package httpapi_test

import (
	_ "embed"
	"net/http"
	"strings"
	"testing"
)

//go:embed testdata/sample_month.csv
var sampleMonth string

func (a *testAPI) wantShares(month, want string) {
	a.t.Helper()
	if status, body := a.do(http.MethodGet, "/api/shares/"+month, ""); status != http.StatusOK || body != want {
		a.t.Errorf("shares for %s:\n got %d %s\nwant 200 %s", month, status, body, want)
	}
}

// saveVATRate adds a rate as a migration would, because no request can.
func (a *testAPI) saveVATRate(day string, basisPoints int) {
	a.t.Helper()
	if _, err := a.pool.Exec(a.t.Context(), "INSERT INTO vat_rates (start_date, basis_points) VALUES ($1, $2)", day, basisPoints); err != nil {
		a.t.Fatalf("add the VAT rate from %s: %v", day, err)
	}
}

// removeFirstVATRate leaves the days that the rate the database starts with covered without one.
func (a *testAPI) removeFirstVATRate() {
	a.t.Helper()
	if _, err := a.pool.Exec(a.t.Context(), "DELETE FROM vat_rates WHERE start_date = '2024-09-01'"); err != nil {
		a.t.Fatalf("remove the first VAT rate: %v", err)
	}
}

// The worked example in CLAUDE.md.
func TestShareIsAPercentageOfSalesWithoutVAT(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Minna", "employee")
	api.saveSplit("/api/splits/2027-01-01/1", `{"basisPoints":5000}`)
	api.saveSales("/api/sales/2027-01-31/1", `{"amountCents":10000}`)
	api.saveSales("/api/sales/2027-02-01/1", `{"amountCents":25100}`)
	api.saveSales("/api/sales/2027-03-01/1", `{"amountCents":77700}`)

	api.wantShares("2027-01", `{"shares":[{"workerId":1,"salesCents":10000,"correctionCents":0,"salesWithoutVatCents":7968,"shareCents":3984,"missing":null}]}`)
	api.wantShares("2027-02", `{"shares":[{"workerId":1,"salesCents":25100,"correctionCents":0,"salesWithoutVatCents":20000,"shareCents":10000,"missing":null}]}`)
	api.wantShares("2026-12", `{"shares":[]}`)
}

// The expected amounts were worked out with exact fractions, outside this code. Rounding every day
// instead of once a month would give 136451, 215247 and 223342.
func TestSampleMonth(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Liisa", "employee")
	api.addWorker("Minna", "employee")
	api.addWorker("Sofia", "employee")
	api.saveSplit("/api/splits/2026-12-01/1", `{"basisPoints":4000}`)
	api.saveSplit("/api/splits/2026-12-01/2", `{"basisPoints":5000}`)
	api.saveSplit("/api/splits/2026-12-16/2", `{"basisPoints":5500}`)
	api.saveSplit("/api/splits/2026-12-01/3", `{"basisPoints":6000}`)
	for _, line := range strings.Split(strings.TrimSpace(sampleMonth), "\n")[1:] {
		fields := strings.Split(line, ",")
		api.saveSales("/api/sales/"+fields[0]+"/"+fields[1], `{"amountCents":`+fields[2]+`}`)
	}

	api.wantShares("2026-12", `{"shares":[`+
		`{"workerId":1,"salesCents":428107,"correctionCents":0,"salesWithoutVatCents":341121,"shareCents":136448,"missing":null},`+
		`{"workerId":2,"salesCents":516252,"correctionCents":0,"salesWithoutVatCents":411356,"shareCents":215248,"missing":null},`+
		`{"workerId":3,"salesCents":467156,"correctionCents":0,"salesWithoutVatCents":372236,"shareCents":223342,"missing":null}]}`)
}

func TestHalfACentIsRoundedUp(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Minna", "employee")
	api.saveVATRate("2027-01-01", 0)
	api.saveSplit("/api/splits/2027-01-01/1", `{"basisPoints":5000}`)
	api.saveSales("/api/sales/2027-01-04/1", `{"amountCents":4001}`)

	api.wantShares("2027-01", `{"shares":[{"workerId":1,"salesCents":4001,"correctionCents":0,"salesWithoutVatCents":4001,"shareCents":2001,"missing":null}]}`)
}

func TestVATRateChangesFromADate(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Minna", "employee")
	api.saveSplit("/api/splits/2027-01-01/1", `{"basisPoints":5000}`)
	api.saveVATRate("2027-01-16", 2500)
	api.saveSales("/api/sales/2027-01-15/1", `{"amountCents":12550}`)
	api.saveSales("/api/sales/2027-01-16/1", `{"amountCents":12500}`)
	api.wantShares("2027-01", `{"shares":[{"workerId":1,"salesCents":25050,"correctionCents":0,"salesWithoutVatCents":20000,"shareCents":10000,"missing":null}]}`)

	const rates = `{"vatRates":[{"from":"2024-09-01","basisPoints":2550},{"from":"2027-01-16","basisPoints":2500}]}`
	if status, body := api.do(http.MethodGet, "/api/vat-rates", ""); status != http.StatusOK || body != rates {
		t.Errorf("rates: got %d %s, want 200 %s", status, body, rates)
	}
	api.wantStatus(http.MethodDelete, "/api/vat-rates/2027-01-16", http.StatusNoContent)
	api.wantStatus(http.MethodDelete, "/api/vat-rates/2027-01-16", http.StatusNotFound)
	api.wantShares("2027-01", `{"shares":[{"workerId":1,"salesCents":25050,"correctionCents":0,"salesWithoutVatCents":19960,"shareCents":9980,"missing":null}]}`)
}

// The rate is fixed by law, so no request reads or changes it.
func TestVATRateIsNotASetting(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Minna", "employee")
	api.saveSplit("/api/splits/2027-01-01/1", `{"basisPoints":5000}`)
	api.saveSales("/api/sales/2027-01-31/1", `{"amountCents":10000}`)

	for _, request := range [][2]string{
		{http.MethodGet, "/api/vat-rates"},
		{http.MethodPut, "/api/vat-rates/2027-01-01"},
		{http.MethodDelete, "/api/vat-rates/2024-09-01"},
	} {
		if status, answer := api.do(request[0], request[1], `{"basisPoints":1000}`); status != http.StatusNotFound {
			t.Errorf("%s %s: got %d %s, want 404", request[0], request[1], status, answer)
		}
	}
	api.wantShares("2027-01", `{"shares":[{"workerId":1,"salesCents":10000,"correctionCents":0,"salesWithoutVatCents":7968,"shareCents":3984,"missing":null}]}`)
}

func TestShareIsNotGuessedWhenANumberIsMissing(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Minna", "employee")
	api.saveSplit("/api/splits/2027-01-06/1", `{"basisPoints":5000}`)
	api.saveSales("/api/sales/2027-01-04/1", `{"amountCents":12550}`)
	api.saveSales("/api/sales/2027-01-05/1", `{"amountCents":12550}`)
	api.saveSales("/api/sales/2027-01-06/1", `{"amountCents":12550}`)
	api.wantShares("2027-01", `{"shares":[{"workerId":1,"salesCents":37650,"correctionCents":0,"salesWithoutVatCents":30000,"shareCents":null,`+
		`"missing":{"what":"percentage","day":"2027-01-04"}}]}`)

	api.saveSales("/api/sales/2024-08-30/1", `{"amountCents":12550}`)
	api.saveSales("/api/sales/2024-08-31/1", `{"amountCents":12550}`)
	api.wantShares("2024-08", `{"shares":[{"workerId":1,"salesCents":25100,"correctionCents":0,"salesWithoutVatCents":null,"shareCents":null,`+
		`"missing":{"what":"vatRate","day":"2024-08-30"}}]}`)
}

func TestInvalidMonthsAndVATRatesAreRefused(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	for _, month := range []string{"2027-13", "2027-1", "January"} {
		api.wantStatus(http.MethodGet, "/api/shares/"+month, http.StatusBadRequest)
	}
	for path, body := range map[string]string{
		"2027-02-30": `{"basisPoints":2550}`,
		"2027-01-01": `{}`,
		"2027-01-02": `{"basisPoints":-1}`,
		"2027-01-03": `{"basisPoints":10001}`,
	} {
		if status, answer := api.do(http.MethodPut, "/api/vat-rates/"+path, body); status != http.StatusBadRequest {
			t.Errorf("save %s from %s: got %d %s, want 400", body, path, status, answer)
		}
	}
	api.wantStatus(http.MethodDelete, "/api/vat-rates/2027-02-30", http.StatusBadRequest)
}
