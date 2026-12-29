package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/corrections"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/sales"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/workers"
)

func listCorrections(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		month, ok := monthInPath(w, r)
		if !ok {
			return
		}
		list, err := corrections.List(r.Context(), db, month)
		if err != nil {
			internalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string][]corrections.Correction{"corrections": list})
	}
}

func saveCorrection(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, ok := idInPath(w, r, corrections.ErrNoCorrection)
		if !ok {
			return
		}
		var body struct {
			WorkerID    int64
			Day         string
			AmountCents int64
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes)).Decode(&body); err != nil {
			writeError(w, http.StatusBadRequest, "send workerId, day and amountCents as JSON")
			return
		}
		day, err := time.Parse(time.DateOnly, body.Day)
		if err != nil {
			writeError(w, http.StatusBadRequest, invalidDay)
			return
		}
		answerCorrectionChange(w, r, corrections.Save(r.Context(), db, corrections.Correction{
			ID: id, WorkerID: body.WorkerID, AmountCents: body.AmountCents,
		}, day))
	}
}

func deleteCorrection(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, ok := idInPath(w, r, corrections.ErrNoCorrection)
		if !ok {
			return
		}
		answerCorrectionChange(w, r, corrections.Delete(r.Context(), db, id))
	}
}

func answerCorrectionChange(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case err == nil:
		w.WriteHeader(http.StatusNoContent)
	case errors.Is(err, corrections.ErrInvalidAmount):
		writeError(w, http.StatusBadRequest, err.Error())
	case errors.Is(err, corrections.ErrNoCorrection), errors.Is(err, sales.ErrNoEmployee):
		writeError(w, http.StatusNotFound, err.Error())
	case errors.Is(err, corrections.ErrDayIsOpen), errors.Is(err, corrections.ErrNoPercentage),
		errors.Is(err, corrections.ErrTooMuch), errors.Is(err, corrections.ErrIDUsed), errors.Is(err, workers.ErrKept):
		writeError(w, http.StatusConflict, err.Error())
	default:
		changeError(w, r, err)
	}
}
