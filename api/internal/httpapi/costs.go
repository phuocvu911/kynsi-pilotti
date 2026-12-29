package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/costs"
)

var errNoCost = errors.New("there is no such cost")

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
		id, ok := idInPath(w, r, errNoCost)
		if !ok {
			return
		}
		var cost costs.Cost
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes)).Decode(&cost); err != nil {
			writeError(w, http.StatusBadRequest, "send day, name, amountCents and vatBasisPoints as JSON")
			return
		}
		cost.ID = id
		day, err := time.Parse(time.DateOnly, cost.Day)
		if err != nil {
			writeError(w, http.StatusBadRequest, invalidDay)
			return
		}
		if err := costs.Save(r.Context(), db, cost, day); err != nil {
			internalError(w, r, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}
