package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/months"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/suppliers"
)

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

func saveSupplier(db *pgxpool.Pool, now func() time.Time) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, ok := idInPath(w, r, suppliers.ErrNoSupplier)
		if !ok {
			return
		}
		var body struct {
			suppliers.Supplier
			// Hide the fields in Supplier, to notice when they are missing: 0 is a valid value.
			LeadTimeDays     *int   `json:"leadTimeDays"`
			ShippingFeeCents *int64 `json:"shippingFeeCents"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes)).Decode(&body); err != nil {
			writeError(w, http.StatusBadRequest, "send name, leadTimeDays, freeShippingCents, shippingFeeCents and termsCheckedOn as JSON")
			return
		}
		checkedOn, err := time.Parse(time.DateOnly, body.TermsCheckedOn)
		if err != nil {
			writeError(w, http.StatusBadRequest, invalidDay)
			return
		}
		switch {
		case body.LeadTimeDays == nil:
			writeError(w, http.StatusBadRequest, suppliers.ErrInvalidLeadTime.Error())
			return
		case body.ShippingFeeCents == nil:
			writeError(w, http.StatusBadRequest, suppliers.ErrInvalidShippingFee.Error())
			return
		}
		body.ID = id
		body.Supplier.LeadTimeDays, body.Supplier.ShippingFeeCents = *body.LeadTimeDays, *body.ShippingFeeCents
		err = suppliers.Save(r.Context(), db, body.Supplier, checkedOn, months.Today(now()))
		switch {
		case err == nil:
			w.WriteHeader(http.StatusNoContent)
		case errors.Is(err, suppliers.ErrInvalidName), errors.Is(err, suppliers.ErrInvalidLeadTime),
			errors.Is(err, suppliers.ErrInvalidShippingFee), errors.Is(err, suppliers.ErrInvalidFreeShipping),
			errors.Is(err, suppliers.ErrInvalidCheckedOn):
			writeError(w, http.StatusBadRequest, err.Error())
		case errors.Is(err, suppliers.ErrNameTaken):
			writeError(w, http.StatusConflict, err.Error())
		default:
			internalError(w, r, err)
		}
	}
}

func deleteSupplier(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, ok := idInPath(w, r, suppliers.ErrNoSupplier)
		if !ok {
			return
		}
		err := suppliers.Delete(r.Context(), db, id)
		switch {
		case err == nil:
			w.WriteHeader(http.StatusNoContent)
		case errors.Is(err, suppliers.ErrNoSupplier):
			writeError(w, http.StatusNotFound, err.Error())
		case errors.Is(err, suppliers.ErrInUse):
			writeError(w, http.StatusConflict, err.Error())
		default:
			internalError(w, r, err)
		}
	}
}
