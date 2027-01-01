package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/suppliers"
)

var errNoSupplier = errors.New("there is no such supplier")

func listSuppliers(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		list, err := suppliers.List(r.Context(), db)
		if err != nil {
			internalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string][]suppliers.Supplier{"suppliers": list})
	}
}

func saveSupplier(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, ok := idInPath(w, r, errNoSupplier)
		if !ok {
			return
		}
		var body suppliers.Supplier
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes)).Decode(&body); err != nil {
			writeError(w, http.StatusBadRequest, "send name, leadTimeDays, freeShippingCents, shippingFeeCents and termsCheckedOn as JSON")
			return
		}
		checkedOn, err := time.Parse(time.DateOnly, body.TermsCheckedOn)
		if err != nil {
			writeError(w, http.StatusBadRequest, invalidDay)
			return
		}
		body.ID = id
		if err := suppliers.Save(r.Context(), db, body, checkedOn); err != nil {
			internalError(w, r, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}
