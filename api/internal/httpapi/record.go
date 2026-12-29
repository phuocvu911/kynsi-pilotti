package httpapi

import (
	"errors"
	"net/http"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/billing"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/record"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/splits"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/workers"
)

type recordAnswer struct {
	Worker      workers.Worker      `json:"worker"`
	Sales       []record.Sale       `json:"sales"`
	Months      []record.Month      `json:"months"`
	Splits      []splits.Split      `json:"splits"`
	Corrections []record.Correction `json:"corrections"`
	Renter      *billing.Renter     `json:"renter"`
	Invoices    []invoiceAnswer     `json:"invoices"`
}

func workerRecord(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, ok := workerInPath(w, r)
		if !ok {
			return
		}
		found, err := record.Of(r.Context(), db, id)
		if errors.Is(err, workers.ErrNoWorker) {
			writeError(w, http.StatusNotFound, err.Error())
			return
		}
		if err != nil {
			internalError(w, r, err)
			return
		}
		answer := recordAnswer{
			Worker: found.Worker, Sales: found.Sales, Months: found.Months, Splits: found.Splits,
			Corrections: found.Corrections, Renter: found.Renter,
			Invoices: make([]invoiceAnswer, len(found.Invoices)),
		}
		for i, invoice := range found.Invoices {
			answer.Invoices[i] = toInvoiceAnswer(invoice)
		}
		writeJSON(w, http.StatusOK, answer)
	}
}
