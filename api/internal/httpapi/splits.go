package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/splits"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/workers"
)

func listSplits(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		list, err := splits.List(r.Context(), db)
		if err != nil {
			internalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string][]splits.Split{"splits": list})
	}
}

func saveSplit(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		from, workerID, ok := dayAndWorker(w, r)
		if !ok {
			return
		}
		basisPoints, ok := basisPointsInBody(w, r)
		if !ok {
			return
		}
		answerSplitChange(w, r, splits.Save(r.Context(), db, workerID, from, basisPoints))
	}
}

func deleteSplit(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		from, workerID, ok := dayAndWorker(w, r)
		if !ok {
			return
		}
		answerSplitChange(w, r, splits.Delete(r.Context(), db, workerID, from))
	}
}

// basisPointsInBody reads {"basisPoints"}. When it can't, it answers and returns false.
func basisPointsInBody(w http.ResponseWriter, r *http.Request) (int64, bool) {
	var body struct{ BasisPoints *int64 }
	err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes)).Decode(&body)
	if err != nil || body.BasisPoints == nil {
		writeError(w, http.StatusBadRequest, "send basisPoints as JSON, in whole hundredths of a percent")
		return 0, false
	}
	return *body.BasisPoints, true
}

func answerSplitChange(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case err == nil:
		w.WriteHeader(http.StatusNoContent)
	case errors.Is(err, workers.ErrKept):
		writeError(w, http.StatusConflict, err.Error())
	case errors.Is(err, splits.ErrInvalidPercentage):
		writeError(w, http.StatusBadRequest, err.Error())
	case errors.Is(err, splits.ErrNoEmployee), errors.Is(err, splits.ErrNoSplit):
		writeError(w, http.StatusNotFound, err.Error())
	default:
		changeError(w, r, err)
	}
}
