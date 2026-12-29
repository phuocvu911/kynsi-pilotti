package httpapi_test

import (
	"net/http"
	"strings"
	"testing"
)

func TestOwnerRenamesAWorker(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Mina", "employee")
	api.addWorker("Anh", "chair_renter")

	api.wantAnswer(http.MethodPut, "/api/workers/1", `{"name":" Minna "}`, http.StatusOK,
		`{"id":1,"name":"Minna","kind":"employee"}`)
	// Sent again after a lost answer, and with only the capital letters changed.
	api.wantAnswer(http.MethodPut, "/api/workers/1", `{"name":"Minna"}`, http.StatusOK,
		`{"id":1,"name":"Minna","kind":"employee"}`)
	api.wantAnswer(http.MethodPut, "/api/workers/2", `{"name":"ANH"}`, http.StatusOK,
		`{"id":2,"name":"ANH","kind":"chair_renter"}`)
	api.wantAnswer(http.MethodGet, "/api/workers", "", http.StatusOK,
		`{"workers":[{"id":2,"name":"ANH","kind":"chair_renter"},{"id":1,"name":"Minna","kind":"employee"}]}`)
}

func TestRenameFollowsTheRulesForANewName(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Minna", "employee")
	api.addWorker("Äiti", "chair_renter")

	for name, body := range map[string]string{
		"not JSON":          `name=Sofia`,
		"no name":           `{}`,
		"blank name":        `{"name":"  "}`,
		"101-letter name":   `{"name":"` + strings.Repeat("ä", 101) + `"}`,
		"control character": `{"name":"Min\u0000na"}`,
		"invisible name":    `{"name":"\u200b"}`,
	} {
		t.Run(name, func(t *testing.T) {
			if status, answer := api.do(http.MethodPut, "/api/workers/1", body); status != http.StatusBadRequest {
				t.Errorf("rename: got %d %s, want 400", status, answer)
			}
		})
	}
	api.wantAnswer(http.MethodPut, "/api/workers/1", `{"name":"äiti"}`, http.StatusConflict,
		`{"error":"there is already a worker with that name"}`)
	for _, path := range []string{"/api/workers/3", "/api/workers/minna"} {
		api.wantAnswer(http.MethodPut, path, `{"name":"Sofia"}`, http.StatusNotFound, `{"error":"there is no such worker"}`)
	}
	api.wantAnswer(http.MethodGet, "/api/workers", "", http.StatusOK,
		`{"workers":[{"id":1,"name":"Minna","kind":"employee"},{"id":2,"name":"Äiti","kind":"chair_renter"}]}`)
	api.newBrowser().wantStatusFor(http.MethodPut, "/api/workers/1", `{"name":"Sofia"}`, http.StatusUnauthorized)
}

func TestRenamingLeavesIssuedInvoicesAsTheyWere(t *testing.T) {
	t.Parallel()
	api := newAPIWithRenters(t)
	api.wantStatusFor(http.MethodPost, "/api/invoices", `{"workerId":1,"month":"2027-01"}`, http.StatusCreated)
	sent := api.pdfText("/api/invoices/1001/pdf")

	api.wantStatusFor(http.MethodPut, "/api/workers/1", `{"name":"Linh"}`, http.StatusOK)
	if now := api.pdfText("/api/invoices/1001/pdf"); now != sent {
		t.Errorf("the invoice changed:\n%s\nwas\n%s", now, sent)
	}
	// The credit note copies the invoice it cancels, not the worker.
	api.wantStatusFor(http.MethodPost, "/api/invoices/1001/credit", "", http.StatusCreated)
	api.wantInPDF("/api/invoices/1002/pdf", "Tmi Anh Nguyễn")
}

const (
	minnasCorrection = "11111111-1111-1111-1111-111111111111"
	linhsCorrection  = "33333333-3333-3333-3333-333333333333"
)

// newAPIWithPastWork has two employees and two renters on 3 February 2027, with January closed.
func newAPIWithPastWork(t *testing.T) *testAPI {
	t.Helper()
	api := newLoggedInAPI(t, at(t, "2027-02-03T10:00:00+02:00"))
	api.addWorker("Minna", "employee")
	api.addWorker("Anh", "chair_renter")
	api.addWorker("Linh", "employee")
	api.addWorker("Bao", "chair_renter")
	api.wantStatusFor(http.MethodPut, "/api/business", salon, http.StatusNoContent)
	api.wantStatusFor(http.MethodPut, "/api/renters/2", renter, http.StatusNoContent)
	api.wantStatusFor(http.MethodPut, "/api/renters/4", renter, http.StatusNoContent)
	for _, worker := range []string{"1", "3"} {
		api.saveSplit("/api/splits/2027-01-01/"+worker, `{"basisPoints":5000}`)
		api.saveSales("/api/sales/2027-01-15/"+worker, `{"amountCents":10000}`)
		api.saveSales("/api/sales/2027-02-02/"+worker, `{"amountCents":10000}`)
	}
	// Anh's January is invoiced (1001), credited (1002) and invoiced again (1003). Bao's is 1004.
	api.wantStatusFor(http.MethodPost, "/api/invoices", `{"workerId":2,"month":"2027-01"}`, http.StatusCreated)
	api.wantStatusFor(http.MethodPost, "/api/invoices/1001/credit", "", http.StatusCreated)
	api.wantStatusFor(http.MethodPost, "/api/invoices", `{"workerId":2,"month":"2027-01"}`, http.StatusCreated)
	api.wantStatusFor(http.MethodPost, "/api/invoices", `{"workerId":4,"month":"2027-01"}`, http.StatusCreated)
	api.wantStatusFor(http.MethodPut, "/api/closed-months/2027-01",
		`{"shares":[{"workerId":1,"shareCents":3984},{"workerId":3,"shareCents":3984}]}`, http.StatusNoContent)
	// Both are paid in February.
	for id, worker := range map[string]string{minnasCorrection: "1", linhsCorrection: "3"} {
		api.wantStatusFor(http.MethodPut, "/api/corrections/"+id,
			`{"workerId":`+worker+`,"day":"2027-01-15","amountCents":2000}`, http.StatusNoContent)
	}
	return api
}

// removeWorkers removes workers whose last day at the salon was lastDay.
func (a *testAPI) removeWorkers(lastDay string, ids ...string) {
	a.t.Helper()
	for _, id := range ids {
		a.wantStatusFor(http.MethodPut, "/api/workers/"+id+"/last-day", `{"lastDay":"`+lastDay+`"}`, http.StatusNoContent)
	}
}

// figures is every answer about what was sold, paid and invoiced.
func (a *testAPI) figures() string {
	a.t.Helper()
	var all strings.Builder
	for _, path := range []string{
		"sales/2027-01-15", "sales/2027-02-02", "splits", "closed-months", "corrections/2027-02",
		"shares/2027-01", "shares/2027-02", "vat/2027-01", "vat/2027-02", "profit/2027-01", "profit/2027-02",
		"invoices", "renters",
	} {
		status, body := a.do(http.MethodGet, "/api/"+path, "")
		if status != http.StatusOK {
			a.t.Fatalf("GET %s: got %d %s, want 200", path, status, body)
		}
		all.WriteString(path + " " + body + "\n")
	}
	for _, number := range []string{"1001", "1002", "1003", "1004"} {
		all.WriteString(a.pdfText("/api/invoices/"+number+"/pdf") + "\n")
	}
	return all.String()
}

func TestRemovingAWorkerChangesNoFigure(t *testing.T) {
	t.Parallel()
	api := newAPIWithPastWork(t)
	before := api.figures()

	api.removeWorkers("2027-02-03", "1", "2", "3", "4")

	if after := api.figures(); after != before {
		t.Errorf("after removing:\n%s\nwas\n%s", after, before)
	}
}

func TestRemovedWorkerIsListedWithTheirLastDay(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-01-04T10:00:00+02:00"))
	api.addWorker("Minna", "employee")
	api.addWorker("Anh", "chair_renter")

	api.removeWorkers("2026-12-31", "1")
	// Sent again after a lost answer.
	api.removeWorkers("2026-12-31", "1")
	api.wantAnswer(http.MethodPut, "/api/workers/1/last-day", `{"lastDay":"2027-01-02"}`, http.StatusConflict,
		`{"error":"they have been removed already","lastDay":"2026-12-31"}`)

	api.wantAnswer(http.MethodGet, "/api/workers", "", http.StatusOK,
		`{"workers":[{"id":2,"name":"Anh","kind":"chair_renter"},{"id":1,"name":"Minna","kind":"employee","lastDay":"2026-12-31"}]}`)
	for _, path := range []string{"/api/workers/3/last-day", "/api/workers/minna/last-day"} {
		api.wantAnswer(http.MethodPut, path, `{"lastDay":"2027-01-04"}`, http.StatusNotFound, `{"error":"there is no such worker"}`)
	}
	api.newBrowser().wantStatusFor(http.MethodPut, "/api/workers/2/last-day", `{"lastDay":"2027-01-04"}`, http.StatusUnauthorized)
	api.wantAnswer(http.MethodPut, "/api/workers/1", `{"name":"Sofia"}`, http.StatusNotFound,
		`{"error":"there is no such worker"}`)
}

func TestLastDayIsNeitherInTheFutureNorBeforeTheLatestSale(t *testing.T) {
	t.Parallel()
	// Half an hour before midnight in Finland.
	api := newLoggedInAPI(t, at(t, "2027-01-04T23:30:00+02:00"))
	api.addWorker("Minna", "employee")
	api.saveSales("/api/sales/2027-01-02/1", `{"amountCents":10000}`)

	for _, body := range []string{`{}`, `lastDay`, `{"lastDay":"2027-13-01"}`, `{"lastDay":"0027-01-04"}`} {
		api.wantStatusFor(http.MethodPut, "/api/workers/1/last-day", body, http.StatusBadRequest)
	}
	api.wantAnswer(http.MethodPut, "/api/workers/1/last-day", `{"lastDay":"2027-01-05"}`, http.StatusBadRequest,
		`{"error":"the last day can't be after today"}`)
	api.wantAnswer(http.MethodPut, "/api/workers/1/last-day", `{"lastDay":"2027-01-01"}`, http.StatusConflict,
		`{"error":"the last day can't be before their latest sale","latestSale":"2027-01-02"}`)
	api.wantAnswer(http.MethodGet, "/api/workers", "", http.StatusOK, `{"workers":[{"id":1,"name":"Minna","kind":"employee"}]}`)
	api.removeWorkers("2027-01-02", "1")
}

func TestNameOfARemovedWorkerIsFreeAgain(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-01-04T10:00:00+02:00"))
	api.addWorker("Minna", "employee")
	api.removeWorkers("2027-01-04", "1")
	api.addWorker("minna", "chair_renter")
	api.addWorker("Sofia", "employee")
	api.wantStatusFor(http.MethodPost, "/api/workers", `{"name":"Minna","kind":"employee"}`, http.StatusConflict)
	api.wantStatusFor(http.MethodPut, "/api/workers/3", `{"name":"MINNA"}`, http.StatusConflict)
	api.removeWorkers("2027-01-04", "2")
	api.wantStatusFor(http.MethodPut, "/api/workers/3", `{"name":"Minna"}`, http.StatusOK)
}

func TestNothingIsEnteredForAfterTheLastDay(t *testing.T) {
	t.Parallel()
	api := newAPIWithPastWork(t)
	api.removeWorkers("2027-02-02", "1", "2")

	const noEmployee = `{"error":"there is no such employee"}`
	api.wantAnswer(http.MethodPut, "/api/sales/2027-02-03/1", `{"amountCents":1}`, http.StatusNotFound, noEmployee)
	api.wantAnswer(http.MethodPut, "/api/splits/2027-02-03/1", `{"basisPoints":1}`, http.StatusNotFound, noEmployee)
	api.wantAnswer(http.MethodPost, "/api/invoices", `{"workerId":2,"month":"2027-03"}`, http.StatusNotFound,
		`{"error":"there is no such chair renter"}`)
	// Up to the last day, work can still be finished.
	api.saveSales("/api/sales/2027-02-01/1", `{"amountCents":1}`)
	api.saveSales("/api/sales/2027-02-02/1", `{"amountCents":2}`)
	api.saveSplit("/api/splits/2027-02-02/1", `{"basisPoints":4000}`)
	api.wantStatusFor(http.MethodDelete, "/api/splits/2027-02-02/1", "", http.StatusConflict)
	api.wantStatusFor(http.MethodPut, "/api/renters/2", strings.Replace(renter, "50000", "40000", 1), http.StatusNoContent)
	api.wantStatusFor(http.MethodPost, "/api/invoices", `{"workerId":2,"month":"2027-02"}`, http.StatusCreated)
}

func TestMonthStillClosesAfterAnEmployeeIsRemoved(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-01-20T10:00:00+02:00"))
	api.addWorker("Minna", "employee")
	// No percentage yet.
	api.saveSales("/api/sales/2027-01-20/1", `{"amountCents":10000}`)
	api.removeWorkers("2027-01-20", "1")

	api.saveSplit("/api/splits/2027-01-01/1", `{"basisPoints":5000}`)
	later := newLoggedInAPISharing(t, api, "2027-02-03T10:00:00+02:00")
	later.wantAnswer(http.MethodPut, "/api/closed-months/2027-01", closing(3984), http.StatusNoContent, "")
}

func TestClosedMonthOfARemovedEmployeeCanBeCorrectedUpToTheirLastDay(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, "2027-02-03T10:00:00+02:00"))
	api.addWorker("Minna", "employee")
	api.saveSplit("/api/splits/2027-01-01/1", `{"basisPoints":5000}`)
	api.removeWorkers("2027-01-14", "1")
	api.wantStatusFor(http.MethodPut, "/api/closed-months/2027-01", closing(), http.StatusNoContent)

	api.wantStatusFor(http.MethodPut, "/api/corrections/"+minnasCorrection,
		`{"workerId":1,"day":"2027-01-14","amountCents":100}`, http.StatusNoContent)
	api.wantAnswer(http.MethodPut, "/api/corrections/"+linhsCorrection,
		`{"workerId":1,"day":"2027-01-15","amountCents":100}`, http.StatusNotFound, `{"error":"there is no such employee"}`)
}
