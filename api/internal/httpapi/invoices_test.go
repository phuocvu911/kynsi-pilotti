package httpapi_test

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/ledongthuc/pdf"
)

// newAPIWithRenters has the salon's details, and two renters who pay 500 € with VAT and 650 € without.
func newAPIWithRenters(t *testing.T) *testAPI {
	t.Helper()
	api := newLoggedInAPI(t, at(t, "2027-01-04T10:00:00+02:00"))
	api.addWorker("Anh", "chair_renter")
	api.addWorker("Bao", "chair_renter")
	api.wantStatusFor(http.MethodPut, "/api/business", salon, http.StatusNoContent)
	api.wantStatusFor(http.MethodPut, "/api/renters/1", renter, http.StatusNoContent)
	api.wantStatusFor(http.MethodPut, "/api/renters/2",
		strings.NewReplacer("7654321-2", "", "50000", "65000", "true", "false").Replace(renter), http.StatusNoContent)
	return api
}

const (
	anhsInvoice = `{"number":1001,"workerId":1,"month":"2027-01","issuedOn":"2027-01-04","dueOn":"2027-01-18","totalCents":62750,"credits":null,"creditedBy":null}`
	baosInvoice = `{"number":1002,"workerId":2,"month":"2027-01","issuedOn":"2027-01-04","dueOn":"2027-01-18","totalCents":65000,"credits":null,"creditedBy":null}`
)

func TestOwnerInvoicesTheRent(t *testing.T) {
	t.Parallel()
	api := newAPIWithRenters(t)
	api.wantAnswer(http.MethodGet, "/api/invoices", "", http.StatusOK, `{"invoices":[]}`)
	api.wantAnswer(http.MethodPost, "/api/invoices", `{"workerId":1,"month":"2027-01"}`, http.StatusCreated, anhsInvoice)
	api.wantAnswer(http.MethodPost, "/api/invoices", `{"workerId":2,"month":"2027-01"}`, http.StatusCreated, baosInvoice)
	// Sent again after a lost answer, it must not bill the same month twice.
	api.wantAnswer(http.MethodPost, "/api/invoices", `{"workerId":1,"month":"2027-01"}`, http.StatusOK, anhsInvoice)
	api.wantAnswer(http.MethodGet, "/api/invoices", "", http.StatusOK, `{"invoices":[`+baosInvoice+`,`+anhsInvoice+`]}`)

	api.wantInPDF("/api/invoices/1001/pdf",
		"LASKU", "1001", "4.1.2027", "18.1.2027",
		"Kynsistudio Malli", "Mallikatu 1 A", "00100 Helsinki", "1234567-1", "FI12345671",
		"Tmi Anh Nguyễn", "Esimerkkitie 5", "33100 Tampere", "7654321-2",
		"Tuolipaikan vuokra", "1.1.2027–31.1.2027",
		"500,00", "ALV 25,5\u00a0%", "127,50", "627,50",
		// The last digit makes 7·1 + 3·0 + 1·0 + 7·1 = 14 up to 20.
		"FI21 1234 5600 0007 85", "10016")
	api.wantInPDF("/api/invoices/1002/pdf", "Veroton myynti", "650,00")
	if text := api.pdfText("/api/invoices/1002/pdf"); strings.Contains(text, "25,5") || strings.Contains(text, "HYVITYS") {
		t.Errorf("an invoice without VAT has a VAT rate or is a credit note:\n%s", text)
	}
}

// The amount to pay once fell off the page.
func TestLongDetailsFitOnTheInvoice(t *testing.T) {
	t.Parallel()
	api := newAPIWithRenters(t)
	wide := strings.Repeat("W", 100)
	api.wantStatusFor(http.MethodPut, "/api/business", strings.NewReplacer(
		"Kynsistudio Malli", wide, "Mallikatu 1 A", wide, "Helsinki", wide).Replace(salon), http.StatusNoContent)
	api.wantStatusFor(http.MethodPut, "/api/renters/1", strings.NewReplacer(
		"Tmi Anh Nguyễn", wide, "Esimerkkitie 5", wide, "Tampere", wide, "50000", "10000000").Replace(renter), http.StatusNoContent)
	api.wantStatusFor(http.MethodPost, "/api/invoices", `{"workerId":1,"month":"2027-01"}`, http.StatusCreated)
	api.wantInPDF("/api/invoices/1001/pdf", "Maksettava", "125\u00a0500,00 €")
}

func TestInvoiceStaysAsItWasSent(t *testing.T) {
	t.Parallel()
	api := newAPIWithRenters(t)
	api.wantStatusFor(http.MethodPost, "/api/invoices", `{"workerId":1,"month":"2027-01"}`, http.StatusCreated)
	sent := api.pdfText("/api/invoices/1001/pdf")

	api.wantStatusFor(http.MethodPut, "/api/business", strings.Replace(salon, "Mallikatu 1 A", "Uusikatu 2", 1), http.StatusNoContent)
	api.wantStatusFor(http.MethodPut, "/api/renters/1", strings.Replace(renter, "50000", "70000", 1), http.StatusNoContent)
	api.saveVATRate("2027-01-01", `{"basisPoints":2400}`)
	if now := api.pdfText("/api/invoices/1001/pdf"); now != sent {
		t.Errorf("the invoice changed:\n%s\nwas\n%s", now, sent)
	}
	for _, query := range []string{"UPDATE invoices SET rent_cents = 1", "DELETE FROM invoices"} {
		if _, err := api.pool.Exec(t.Context(), query); err == nil {
			t.Errorf("%s: want the database to refuse it", query)
		}
	}
}

func TestWrongInvoiceIsCreditedAndSentAgain(t *testing.T) {
	t.Parallel()
	api := newAPIWithRenters(t)
	const january = `{"workerId":1,"month":"2027-01"}`
	api.wantStatusFor(http.MethodPost, "/api/invoices", january, http.StatusCreated)

	const credit = `{"number":1002,"workerId":1,"month":"2027-01","issuedOn":"2027-01-04","dueOn":null,"totalCents":-62750,"credits":1001,"creditedBy":null}`
	api.wantAnswer(http.MethodPost, "/api/invoices/1001/credit", "", http.StatusCreated, credit)
	api.wantAnswer(http.MethodPost, "/api/invoices/1001/credit", "", http.StatusOK, credit)
	api.wantAnswer(http.MethodPost, "/api/invoices/1002/credit", "", http.StatusConflict, `{"error":"a credit note can't be credited"}`)
	api.wantStatusFor(http.MethodPost, "/api/invoices/1003/credit", "", http.StatusNotFound)
	api.wantInPDF("/api/invoices/1002/pdf", "HYVITYSLASKU", "1002", "Hyvitys laskulle 1001", "4.1.2027",
		"−500,00", "−127,50", "−627,50", "Kynsistudio Malli", "Tmi Anh Nguyễn")
	// Nobody should pay a credit note.
	if text := api.pdfText("/api/invoices/1002/pdf"); strings.Contains(text, "FI21") || strings.Contains(text, "Eräpäivä") {
		t.Errorf("the credit note asks for a payment:\n%s", text)
	}

	api.wantStatusFor(http.MethodPut, "/api/renters/1", strings.Replace(renter, "50000", "40000", 1), http.StatusNoContent)
	const corrected = `{"number":1003,"workerId":1,"month":"2027-01","issuedOn":"2027-01-04","dueOn":"2027-01-18","totalCents":50200,"credits":null,"creditedBy":null}`
	api.wantAnswer(http.MethodPost, "/api/invoices", january, http.StatusCreated, corrected)
	api.wantAnswer(http.MethodGet, "/api/invoices", "", http.StatusOK,
		`{"invoices":[`+corrected+`,`+credit+`,`+strings.Replace(anhsInvoice, `"creditedBy":null`, `"creditedBy":1002`, 1)+`]}`)
}

func TestInvoiceUsesTheVATRateAtTheEndOfItsMonth(t *testing.T) {
	t.Parallel()
	api := newAPIWithRenters(t)
	api.saveVATRate("2027-01-31", `{"basisPoints":1000}`)
	api.saveVATRate("2027-02-01", `{"basisPoints":2000}`)
	// 10% of 100,05 € is 10,005 €, and half a cent goes up.
	api.wantStatusFor(http.MethodPut, "/api/renters/1", strings.Replace(renter, "50000", "10005", 1), http.StatusNoContent)
	status, body := api.do(http.MethodPost, "/api/invoices", `{"workerId":1,"month":"2027-01"}`)
	if status != http.StatusCreated || !strings.Contains(body, `"totalCents":11006`) {
		t.Errorf("got %d %s, want 201 with 11006 cents", status, body)
	}
	api.wantInPDF("/api/invoices/1001/pdf", "ALV 10\u00a0%", "10,01")
}

func TestInvoicesThatCannotBeMadeAreRefused(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-01-31T23:30:00+02:00"))
	api.addWorker("Anh", "chair_renter")
	api.addWorker("Minna", "employee")
	const january = `{"workerId":1,"month":"2027-01"}`
	api.wantAnswer(http.MethodPost, "/api/invoices", january, http.StatusConflict, `{"error":"the salon's details are missing","missing":"business"}`)
	api.wantStatusFor(http.MethodPut, "/api/business", salon, http.StatusNoContent)
	api.wantAnswer(http.MethodPost, "/api/invoices", january, http.StatusConflict, `{"error":"the renter's details are missing","missing":"renter"}`)
	api.wantStatusFor(http.MethodPut, "/api/renters/1", renter, http.StatusNoContent)
	for body, want := range map[string]int{
		`{"workerId":2,"month":"2027-01"}`: http.StatusNotFound,
		`{"workerId":3,"month":"2027-01"}`: http.StatusNotFound,
		`{"workerId":1,"month":"2027-13"}`: http.StatusBadRequest,
		`{"workerId":1}`:                   http.StatusBadRequest,
		// Rent can be billed one month ahead.
		`{"workerId":1,"month":"2027-03"}`: http.StatusConflict,
		`{"workerId":1,"month":"2027-02"}`: http.StatusCreated,
		// There is no VAT rate before September 2024.
		`{"workerId":1,"month":"2024-08"}`: http.StatusConflict,
	} {
		api.wantStatusFor(http.MethodPost, "/api/invoices", body, want)
	}
	for _, number := range []string{"1000", "1002", "x"} {
		api.wantStatusFor(http.MethodGet, "/api/invoices/"+number+"/pdf", "", http.StatusNotFound)
	}
}

// Two numbers must never be the same, and none may be left out.
func TestInvoicesMadeAtTheSameTimeAreNumberedInOrder(t *testing.T) {
	t.Parallel()
	api := newAPIWithRenters(t)
	const count = 8
	done := make(chan string, count)
	for i := range count {
		body := `{"workerId":1,"month":"2026-0` + string(rune('1'+i)) + `"}`
		go func() {
			_, answer := api.do(http.MethodPost, "/api/invoices", body)
			done <- answer
		}()
	}
	seen := map[int]bool{}
	for range count {
		var invoice struct{ Number int }
		answer := <-done
		if err := json.Unmarshal([]byte(answer), &invoice); err != nil {
			t.Fatalf("read %s: %v", answer, err)
		}
		seen[invoice.Number] = true
	}
	for number := 1001; number <= 1000+count; number++ {
		if !seen[number] {
			t.Errorf("no invoice has number %d", number)
		}
	}
}

func (a *testAPI) wantInPDF(path string, want ...string) {
	a.t.Helper()
	text := a.pdfText(path)
	for _, part := range want {
		if !strings.Contains(text, part) {
			a.t.Errorf("%s has no %q:\n%s", path, part, text)
		}
	}
}

// pdfText returns the text of a PDF, one line for each piece of text that was placed on the page.
func (a *testAPI) pdfText(path string) string {
	a.t.Helper()
	status, body := a.do(http.MethodGet, path, "")
	if status != http.StatusOK {
		a.t.Fatalf("get %s: got %d %s, want 200", path, status, body)
	}
	reader, err := pdf.NewReader(bytes.NewReader([]byte(body)), int64(len(body)))
	if err != nil {
		a.t.Fatalf("open %s: %v", path, err)
	}
	plain, err := reader.GetPlainText()
	if err != nil {
		a.t.Fatalf("read %s: %v", path, err)
	}
	text, err := io.ReadAll(plain)
	if err != nil {
		a.t.Fatalf("read %s: %v", path, err)
	}
	return string(text)
}
