package httpapi

import (
	"io"
	"net/http"
	"time"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/months"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/receipts"
)

// Reads a photo of a receipt, to fill in a cost. Nothing is stored.
func scanReceipt(scanner receipts.Scanner, now func() time.Time) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		image, err := io.ReadAll(r.Body)
		if err != nil {
			internalError(w, r, err)
			return
		}
		receipt, err := scanner.Scan(r.Context(), image, http.DetectContentType(image), months.Today(now()))
		if err != nil {
			internalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, receipt)
	}
}
