package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/months"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/workers"
)

func listWorkers(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		list, err := workers.List(r.Context(), db)
		if err != nil {
			internalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string][]workers.Worker{"workers": list})
	}
}

func addWorker(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Name string
			Kind workers.Kind
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes)).Decode(&body); err != nil {
			writeError(w, http.StatusBadRequest, "send a name and kind as JSON")
			return
		}
		worker, err := workers.Add(r.Context(), db, body.Name, body.Kind)
		if errors.Is(err, workers.ErrInvalidName) || errors.Is(err, workers.ErrInvalidKind) {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		if errors.Is(err, workers.ErrNameTaken) {
			writeError(w, http.StatusConflict, err.Error())
			return
		}
		if err != nil {
			internalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusCreated, worker)
	}
}

// workerInPath reads {workerID} from the path. When it can't, it answers and returns false.
func workerInPath(w http.ResponseWriter, r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(r.PathValue("workerID"), 10, 64)
	if err != nil {
		writeError(w, http.StatusNotFound, workers.ErrNoWorker.Error())
		return 0, false
	}
	return id, true
}

func renameWorker(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, ok := workerInPath(w, r)
		if !ok {
			return
		}
		var body struct{ Name string }
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes)).Decode(&body); err != nil {
			writeError(w, http.StatusBadRequest, "send a name as JSON")
			return
		}
		worker, err := workers.Rename(r.Context(), db, id, body.Name)
		switch {
		case errors.Is(err, workers.ErrInvalidName):
			writeError(w, http.StatusBadRequest, err.Error())
		case errors.Is(err, workers.ErrNameTaken):
			writeError(w, http.StatusConflict, err.Error())
		case errors.Is(err, workers.ErrNoWorker):
			writeError(w, http.StatusNotFound, err.Error())
		case err != nil:
			internalError(w, r, err)
		default:
			writeJSON(w, http.StatusOK, worker)
		}
	}
}

func removeWorker(db *pgxpool.Pool, now func() time.Time) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, ok := workerInPath(w, r)
		if !ok {
			return
		}
		var body struct{ LastDay string }
		err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes)).Decode(&body)
		lastDay, dayErr := time.Parse(time.DateOnly, body.LastDay)
		if err != nil || dayErr != nil {
			writeError(w, http.StatusBadRequest, workers.ErrInvalidDay.Error())
			return
		}
		err = workers.Remove(r.Context(), db, id, lastDay, months.Today(now()))
		if later, ok := errors.AsType[*workers.SoldLaterError](err); ok {
			writeJSON(w, http.StatusConflict, map[string]string{"error": err.Error(), "latestSale": later.LatestSale})
			return
		}
		if later, ok := errors.AsType[*workers.InvoicedLaterError](err); ok {
			writeJSON(w, http.StatusConflict, map[string]string{"error": err.Error(), "invoicedMonth": later.InvoicedMonth})
			return
		}
		if removed, ok := errors.AsType[*workers.RemovedError](err); ok {
			writeJSON(w, http.StatusConflict, map[string]string{"error": err.Error(), "lastDay": removed.LastDay})
			return
		}
		switch {
		case errors.Is(err, workers.ErrInvalidDay), errors.Is(err, workers.ErrFutureDay):
			writeError(w, http.StatusBadRequest, err.Error())
		case errors.Is(err, workers.ErrNoWorker):
			writeError(w, http.StatusNotFound, err.Error())
		case err != nil:
			internalError(w, r, err)
		default:
			w.WriteHeader(http.StatusNoContent)
		}
	}
}
