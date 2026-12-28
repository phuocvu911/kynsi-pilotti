package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/corrections"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/sales"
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
		id, ok := correctionInPath(w, r)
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
		id, ok := correctionInPath(w, r)
		if !ok {
			return
		}
		answerCorrectionChange(w, r, corrections.Delete(r.Context(), db, id))
	}
}

var uuidPattern = regexp.MustCompile(`^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$`)

// correctionInPath reads {id} from the path. When it can't, it answers and returns false.
func correctionInPath(w http.ResponseWriter, r *http.Request) (string, bool) {
	id := r.PathValue("id")
	if !uuidPattern.MatchString(id) {
		writeError(w, http.StatusNotFound, corrections.ErrNoCorrection.Error())
		return "", false
	}
	return id, true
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
		errors.Is(err, corrections.ErrTooMuch), errors.Is(err, corrections.ErrIDUsed):
		writeError(w, http.StatusConflict, err.Error())
	default:
		changeError(w, r, err)
	}
}
