package httpapi

import (
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/vat"
)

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
