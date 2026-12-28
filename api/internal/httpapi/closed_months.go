package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/months"
)

func closedMonths(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		month, err := months.ClosedThrough(r.Context(), db)
		if err != nil {
			internalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]*string{"closedThrough": month})
	}
}

func closeMonth(db *pgxpool.Pool, now func() time.Time) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		month, ok := monthInPath(w, r)
		if !ok {
			return
		}
		var body struct{ TotalShareCents *int64 }
		err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes)).Decode(&body)
		if err != nil || body.TotalShareCents == nil {
			writeError(w, http.StatusBadRequest, "send totalShareCents as JSON, in whole cents")
			return
		}
		err = months.Close(r.Context(), db, month, now(), *body.TotalShareCents)
		if earlier, ok := errors.AsType[*months.EarlierOpenError](err); ok {
			writeJSON(w, http.StatusConflict, map[string]string{"error": err.Error(), "closeFirst": earlier.Month})
			return
		}
		if errors.Is(err, months.ErrNotOver) || errors.Is(err, months.ErrMissing) || errors.Is(err, months.ErrChanged) {
			writeError(w, http.StatusConflict, err.Error())
			return
		}
		if err != nil {
			internalError(w, r, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}

// monthInPath reads {month} from the path. When it can't, it answers and returns false.
func monthInPath(w http.ResponseWriter, r *http.Request) (time.Time, bool) {
	month, err := time.Parse("2006-01", r.PathValue("month"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "write the month as YYYY-MM")
		return time.Time{}, false
	}
	return month, true
}

// changeError answers a change that failed for a reason its handler doesn't know.
func changeError(w http.ResponseWriter, r *http.Request, err error) {
	if months.IsClosedDay(err) {
		writeError(w, http.StatusConflict, "that day is in a closed month")
		return
	}
	internalError(w, r, err)
}
