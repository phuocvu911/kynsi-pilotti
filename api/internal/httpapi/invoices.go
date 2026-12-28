package httpapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/billing"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/invoices"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/months"
)

type invoiceAnswer struct {
	Number     int64   `json:"number"`
	WorkerID   int64   `json:"workerId"`
	Month      string  `json:"month"`
	IssuedOn   string  `json:"issuedOn"`
	DueOn      *string `json:"dueOn"`
	TotalCents int64   `json:"totalCents"`
	Credits    *int64  `json:"credits"`
	CreditedBy *int64  `json:"creditedBy"`
}

func toInvoiceAnswer(i invoices.Invoice) invoiceAnswer {
	answer := invoiceAnswer{
		Number: i.Number, WorkerID: i.WorkerID, Month: i.Month.Format("2006-01"),
		IssuedOn: i.IssuedOn.Format(time.DateOnly), TotalCents: i.TotalCents(),
		Credits: i.Credits, CreditedBy: i.CreditedBy,
	}
	if i.DueOn != nil {
		answer.DueOn = new(i.DueOn.Format(time.DateOnly))
	}
	return answer
}

func listInvoices(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		list, err := invoices.List(r.Context(), db)
		if err != nil {
			internalError(w, r, err)
			return
		}
		answers := make([]invoiceAnswer, len(list))
		for i, invoice := range list {
			answers[i] = toInvoiceAnswer(invoice)
		}
		writeJSON(w, http.StatusOK, map[string][]invoiceAnswer{"invoices": answers})
	}
}

func createInvoice(db *pgxpool.Pool, now func() time.Time) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			WorkerID int64
			Month    string
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes)).Decode(&body); err != nil {
			writeError(w, http.StatusBadRequest, "send workerId and month as JSON")
			return
		}
		month, err := time.Parse("2006-01", body.Month)
		if err != nil {
			writeError(w, http.StatusBadRequest, invalidMonth)
			return
		}
		invoice, isNew, err := invoices.Create(r.Context(), db, body.WorkerID, month, months.Today(now()))
		answerNewInvoice(w, r, invoice, isNew, err)
	}
}

func creditInvoice(db *pgxpool.Pool, now func() time.Time) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		number, ok := invoiceInPath(w, r)
		if !ok {
			return
		}
		note, isNew, err := invoices.Credit(r.Context(), db, number, months.Today(now()))
		answerNewInvoice(w, r, note, isNew, err)
	}
}

func invoicePDF(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		number, ok := invoiceInPath(w, r)
		if !ok {
			return
		}
		invoice, err := invoices.Get(r.Context(), db, number)
		if errors.Is(err, invoices.ErrNoInvoice) {
			writeError(w, http.StatusNotFound, err.Error())
			return
		}
		if err != nil {
			internalError(w, r, err)
			return
		}
		file, err := invoice.PDF()
		if err != nil {
			internalError(w, r, err)
			return
		}
		w.Header().Set("Content-Type", "application/pdf")
		w.Header().Set("Content-Disposition", fmt.Sprintf(`inline; filename="lasku-%d.pdf"`, number))
		// It holds personal data.
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write(file)
	}
}

// invoiceInPath reads {number} from the path. When it can't, it answers and returns false.
func invoiceInPath(w http.ResponseWriter, r *http.Request) (int64, bool) {
	number, err := strconv.ParseInt(r.PathValue("number"), 10, 64)
	if err != nil {
		writeError(w, http.StatusNotFound, invoices.ErrNoInvoice.Error())
		return 0, false
	}
	return number, true
}

func answerNewInvoice(w http.ResponseWriter, r *http.Request, invoice invoices.Invoice, isNew bool, err error) {
	switch {
	case err == nil && isNew:
		writeJSON(w, http.StatusCreated, toInvoiceAnswer(invoice))
	case err == nil:
		writeJSON(w, http.StatusOK, toInvoiceAnswer(invoice))
	case errors.Is(err, invoices.ErrBusinessMissing):
		writeJSON(w, http.StatusConflict, map[string]string{"error": err.Error(), "missing": "business"})
	case errors.Is(err, invoices.ErrRenterMissing):
		writeJSON(w, http.StatusConflict, map[string]string{"error": err.Error(), "missing": "renter"})
	case errors.Is(err, invoices.ErrVATRateMissing), errors.Is(err, invoices.ErrTooEarly),
		errors.Is(err, invoices.ErrIsCreditNote):
		writeError(w, http.StatusConflict, err.Error())
	case errors.Is(err, invoices.ErrNoInvoice), errors.Is(err, billing.ErrNoRenter):
		writeError(w, http.StatusNotFound, err.Error())
	default:
		internalError(w, r, err)
	}
}
