package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/sales"
)

const invalidDay = "write the day as YYYY-MM-DD"

func listSales(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		day, err := time.Parse(time.DateOnly, r.PathValue("day"))
		if err != nil {
			writeError(w, http.StatusBadRequest, invalidDay)
			return
		}
		list, err := sales.List(r.Context(), db, day)
		if err != nil {
			internalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string][]sales.Total{"sales": list})
	}
}

// dayAndWorker reads {day} and {workerID} from the path. When it can't, it answers and returns false.
func dayAndWorker(w http.ResponseWriter, r *http.Request) (day time.Time, workerID int64, ok bool) {
	day, err := time.Parse(time.DateOnly, r.PathValue("day"))
	if err != nil {
		writeError(w, http.StatusBadRequest, invalidDay)
		return time.Time{}, 0, false
	}
	workerID, err = strconv.ParseInt(r.PathValue("workerID"), 10, 64)
	if err != nil {
		writeError(w, http.StatusNotFound, sales.ErrNoEmployee.Error())
		return time.Time{}, 0, false
	}
	return day, workerID, true
}

func saveSales(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		day, workerID, ok := dayAndWorker(w, r)
		if !ok {
			return
		}
		var body struct{ AmountCents *int64 }
		err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes)).Decode(&body)
		if err != nil || body.AmountCents == nil {
			writeError(w, http.StatusBadRequest, "send amountCents as JSON, in whole cents")
			return
		}
		err = sales.Save(r.Context(), db, day, sales.Total{WorkerID: workerID, AmountCents: *body.AmountCents})
		if errors.Is(err, sales.ErrInvalidAmount) {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		if errors.Is(err, sales.ErrNoEmployee) {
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
