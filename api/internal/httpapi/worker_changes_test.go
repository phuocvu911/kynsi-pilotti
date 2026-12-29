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
