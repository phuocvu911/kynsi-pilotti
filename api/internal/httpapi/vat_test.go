package httpapi_test

import (
	"net/http"
	"strings"
	"testing"
)

func (a *testAPI) wantVAT(month, want string) {
	a.t.Helper()
	a.wantAnswer(http.MethodGet, "/api/vat/"+month, "", http.StatusOK, want)
}

func TestVATOfSalesIsPartOfTheirPrice(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Liisa", "employee")
	api.addWorker("Minna", "employee")
	api.saveSales("/api/sales/2027-01-31/1", `{"amountCents":77700}`)
	// Two equal sales on one day both count.
	api.saveSales("/api/sales/2027-02-28/1", `{"amountCents":12550}`)
	api.saveSales("/api/sales/2027-02-28/2", `{"amountCents":12550}`)
	api.saveSales("/api/sales/2027-03-01/1", `{"amountCents":77700}`)

	api.wantVAT("2027-02", `{"salesCents":25100,"salesVatCents":5100,"rentCents":0,"rentVatCents":0,"noRateOn":null}`)
	api.wantVAT("2026-12", `{"salesCents":0,"salesVatCents":0,"rentCents":0,"rentVatCents":0,"noRateOn":null}`)
	api.wantAnswer(http.MethodGet, "/api/vat/2027-13", "", http.StatusBadRequest, `{"error":"write the month as YYYY-MM"}`)

	// Saved only now, so that it can't hide a missing sale above.
	api.saveSales("/api/sales/2027-02-01/1", `{"amountCents":12550}`)
	api.wantVAT("2027-02", `{"salesCents":37650,"salesVatCents":7650,"rentCents":0,"rentVatCents":0,"noRateOn":null}`)
}

// 14 115.15 € / 1.255 is 11 247.13 € without VAT, worked out outside this code.
func TestVATOfTheSampleMonth(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	for _, name := range []string{"Liisa", "Minna", "Sofia"} {
		api.addWorker(name, "employee")
	}
	for _, line := range strings.Split(strings.TrimSpace(sampleMonth), "\n")[1:] {
		fields := strings.Split(line, ",")
		api.saveSales("/api/sales/"+fields[0]+"/"+fields[1], `{"amountCents":`+fields[2]+`}`)
	}

	api.wantVAT("2026-12", `{"salesCents":1411515,"salesVatCents":286802,"rentCents":0,"rentVatCents":0,"noRateOn":null}`)
}

func TestVATUsesTheRateOfEachDay(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Minna", "employee")
	api.saveVATRate("2027-01-16", `{"basisPoints":1000}`)
	api.saveSales("/api/sales/2027-01-15/1", `{"amountCents":12550}`)
	api.saveSales("/api/sales/2027-01-16/1", `{"amountCents":11000}`)

	api.wantVAT("2027-01", `{"salesCents":23550,"salesVatCents":3550,"rentCents":0,"rentVatCents":0,"noRateOn":null}`)
}

// 100.01 € / 1.255 + 100.04 € / 1.10 is 170.6347… € without VAT, worked out outside this code.
// Rounding each rate on its own would give 170.64 €.
func TestVATIsRoundedOnceForTheMonth(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Minna", "employee")
	api.saveVATRate("2027-01-16", `{"basisPoints":1000}`)
	api.saveSales("/api/sales/2027-01-15/1", `{"amountCents":10001}`)
	api.saveSales("/api/sales/2027-01-16/1", `{"amountCents":10004}`)

	api.wantVAT("2027-01", `{"salesCents":20005,"salesVatCents":2942,"rentCents":0,"rentVatCents":0,"noRateOn":null}`)
}

func TestVATOfSalesIsUnknownWithoutARate(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Minna", "employee")
	api.saveSales("/api/sales/2024-08-31/1", `{"amountCents":10000}`)
	api.saveSales("/api/sales/2024-08-30/1", `{"amountCents":5000}`)

	api.wantVAT("2024-08", `{"salesCents":15000,"salesVatCents":null,"rentCents":0,"rentVatCents":0,"noRateOn":"2024-08-30"}`)
}

func TestVATCountsAllSalesWhenSomeDaysHaveNoRate(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Minna", "employee")
	api.saveVATRate("2024-08-31", `{"basisPoints":2400}`)
	api.saveSales("/api/sales/2024-08-30/1", `{"amountCents":5000}`)
	api.saveSales("/api/sales/2024-08-31/1", `{"amountCents":10000}`)

	api.wantVAT("2024-08", `{"salesCents":15000,"salesVatCents":null,"rentCents":0,"rentVatCents":0,"noRateOn":"2024-08-30"}`)
}

// A correction counts in the month it is paid in, with the VAT rate of the sales it corrects.
func TestVATIncludesCorrections(t *testing.T) {
	t.Parallel()
	api := newAPIWithClosedJanuary(t)
	api.saveVATRate("2027-02-01", `{"basisPoints":1000}`)
	api.saveCorrection(correction1, `{"workerId":1,"day":"2027-01-04","amountCents":12550}`)

	api.wantVAT("2027-02", `{"salesCents":12550,"salesVatCents":2550,"rentCents":0,"rentVatCents":0,"noRateOn":null}`)
	// January keeps the VAT of its own 100.00 €.
	api.wantVAT("2027-01", `{"salesCents":10000,"salesVatCents":2032,"rentCents":0,"rentVatCents":0,"noRateOn":null}`)
}

// The invoice's month counts, not the day it is made. A credit note takes its invoice's VAT back.
func TestVATIncludesInvoicedRent(t *testing.T) {
	t.Parallel()
	api := newAPIWithRenters(t)
	const nothing = `{"salesCents":0,"salesVatCents":0,"rentCents":0,"rentVatCents":0,"noRateOn":null}`
	api.wantStatusFor(http.MethodPost, "/api/invoices", `{"workerId":1,"month":"2027-02"}`, http.StatusCreated)
	api.wantStatusFor(http.MethodPost, "/api/invoices", `{"workerId":2,"month":"2027-02"}`, http.StatusCreated)
	api.wantVAT("2027-01", nothing)
	api.wantVAT("2027-02", `{"salesCents":0,"salesVatCents":0,"rentCents":115000,"rentVatCents":12750,"noRateOn":null}`)

	api.wantStatusFor(http.MethodPost, "/api/invoices/1001/credit", "", http.StatusCreated)
	api.wantVAT("2027-02", `{"salesCents":0,"salesVatCents":0,"rentCents":65000,"rentVatCents":0,"noRateOn":null}`)
}
