package httpapi

import (
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/vat"
)

func listVATRates(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		list, err := vat.List(r.Context(), db)
		if err != nil {
			internalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string][]vat.Rate{"vatRates": list})
	}
}

func saveVATRate(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		from, ok := dayInPath(w, r)
		if !ok {
			return
		}
		basisPoints, ok := basisPointsInBody(w, r)
		if !ok {
			return
		}
		err := vat.Save(r.Context(), db, from, basisPoints)
		if errors.Is(err, vat.ErrInvalidRate) {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		if err != nil {
			changeError(w, r, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}

func deleteVATRate(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		from, ok := dayInPath(w, r)
		if !ok {
			return
		}
		err := vat.Delete(r.Context(), db, from)
		if errors.Is(err, vat.ErrNoRate) {
			writeError(w, http.StatusNotFound, err.Error())
			return
		}
		if err != nil {
			changeError(w, r, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}

func estimateVAT(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		month, ok := monthInPath(w, r)
		if !ok {
			return
		}
		estimate, err := vat.EstimateMonth(r.Context(), db, month)
		if err != nil {
			internalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, estimate)
	}
}

// dayInPath reads {day} from the path. When it can't, it answers and returns false.
func dayInPath(w http.ResponseWriter, r *http.Request) (time.Time, bool) {
	day, err := time.Parse(time.DateOnly, r.PathValue("day"))
	if err != nil {
		writeError(w, http.StatusBadRequest, invalidDay)
		return time.Time{}, false
	}
	return day, true
}
