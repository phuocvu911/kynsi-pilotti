package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"

	"github.com/jackc/pgx/v5/pgxpool"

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
