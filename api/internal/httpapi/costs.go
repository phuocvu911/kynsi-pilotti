package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/costs"
)

func listCosts(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		month, ok := monthInPath(w, r)
		if !ok {
			return
		}
		list, err := costs.List(r.Context(), db, month)
		if err != nil {
			internalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string][]costs.Cost{"costs": list})
	}
}

func saveCost(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, ok := idInPath(w, r, costs.ErrNoCost)
		if !ok {
			return
		}
		var body struct {
			costs.Cost
			// Hides the field in Cost, to notice when it is missing: 0 is a valid rate.
			VATBasisPoints *int `json:"vatBasisPoints"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes)).Decode(&body); err != nil {
			writeError(w, http.StatusBadRequest, "send day, name, amountCents and vatBasisPoints as JSON")
			return
		}
		day, err := time.Parse(time.DateOnly, body.Day)
		if err != nil {
			writeError(w, http.StatusBadRequest, invalidDay)
			return
		}
		if body.VATBasisPoints == nil {
			writeError(w, http.StatusBadRequest, costs.ErrInvalidVAT.Error())
			return
		}
		body.ID, body.Cost.VATBasisPoints = id, *body.VATBasisPoints
		err = costs.Save(r.Context(), db, body.Cost, day)
		switch {
		case err == nil:
			w.WriteHeader(http.StatusNoContent)
		case errors.Is(err, costs.ErrInvalidName), errors.Is(err, costs.ErrInvalidAmount),
			errors.Is(err, costs.ErrInvalidVAT):
			writeError(w, http.StatusBadRequest, err.Error())
		default:
			internalError(w, r, err)
		}
	}
}

func deleteCost(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, ok := idInPath(w, r, costs.ErrNoCost)
		if !ok {
			return
		}
		err := costs.Delete(r.Context(), db, id)
		if errors.Is(err, costs.ErrNoCost) {
			writeError(w, http.StatusNotFound, err.Error())
			return
		}
		if err != nil {
			internalError(w, r, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}
