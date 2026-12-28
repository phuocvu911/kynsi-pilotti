package httpapi

import (
	"encoding/json"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/sales"
)

func listSales(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		day, err := time.Parse(time.DateOnly, r.PathValue("day"))
		if err != nil {
			internalError(w, r, err)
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

func saveSales(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		day, err := time.Parse(time.DateOnly, r.PathValue("day"))
		if err != nil {
			internalError(w, r, err)
			return
		}
		workerID, err := strconv.ParseInt(r.PathValue("workerID"), 10, 64)
		if err != nil {
			internalError(w, r, err)
			return
		}
		var body struct{ AmountCents int64 }
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes)).Decode(&body); err != nil {
			internalError(w, r, err)
			return
		}
		if err := sales.Save(r.Context(), db, day, sales.Total{WorkerID: workerID, AmountCents: body.AmountCents}); err != nil {
			internalError(w, r, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}
