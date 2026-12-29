package httpapi

import (
	"errors"
	"net/http"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/employer"
)

func listEmployerCostRates(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		list, err := employer.List(r.Context(), db)
		if err != nil {
			internalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string][]employer.Rate{"employerCostRates": list})
	}
}

func saveEmployerCostRate(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		from, ok := dayInPath(w, r)
		if !ok {
			return
		}
		basisPoints, ok := basisPointsInBody(w, r)
		if !ok {
			return
		}
		err := employer.Save(r.Context(), db, from, basisPoints)
		if errors.Is(err, employer.ErrInvalidRate) {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		if err != nil {
			internalError(w, r, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}

func deleteEmployerCostRate(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		from, ok := dayInPath(w, r)
		if !ok {
			return
		}
		err := employer.Delete(r.Context(), db, from)
		if errors.Is(err, employer.ErrNoRate) {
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
