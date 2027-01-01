package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/inventory"
)

func listInventory(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		list, err := inventory.List(r.Context(), db)
		if err != nil {
			internalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string][]inventory.Item{"items": list})
	}
}

func saveItem(db *pgxpool.Pool, now func() time.Time) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, ok := idInPath(w, r, inventory.ErrNoItem)
		if !ok {
			return
		}
		var body struct {
			inventory.Item
			// Hides the field in Item, to notice when it is missing: 0 is a valid count.
			Count *int `json:"count"`
			// The same for the unit: one that is sent must be one of the units, also when empty.
			Unit *inventory.Unit `json:"unit"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes)).Decode(&body); err != nil {
			writeError(w, http.StatusBadRequest, "send name, kind, count and warnAt as JSON")
			return
		}
		if body.Count == nil {
			writeError(w, http.StatusBadRequest, inventory.ErrInvalidCount.Error())
			return
		}
		body.ID, body.Item.Count = id, *body.Count
		if body.Unit != nil {
			if *body.Unit == "" {
				writeError(w, http.StatusBadRequest, inventory.ErrInvalidUnit.Error())
				return
			}
			body.Item.Unit = *body.Unit
		}
		err := inventory.Save(r.Context(), db, body.Item, now())
		switch {
		case err == nil:
			w.WriteHeader(http.StatusNoContent)
		case errors.Is(err, inventory.ErrInvalidName), errors.Is(err, inventory.ErrInvalidKind),
			errors.Is(err, inventory.ErrInvalidUnit), errors.Is(err, inventory.ErrInvalidCount),
			errors.Is(err, inventory.ErrInvalidWarnAt), errors.Is(err, inventory.ErrNoWarnAt):
			writeError(w, http.StatusBadRequest, err.Error())
		case errors.Is(err, inventory.ErrNameTaken):
			writeError(w, http.StatusConflict, err.Error())
		case errors.Is(err, inventory.ErrNoItem):
			writeError(w, http.StatusNotFound, err.Error())
		default:
			internalError(w, r, err)
		}
	}
}

func deleteItem(db *pgxpool.Pool, now func() time.Time) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, ok := idInPath(w, r, inventory.ErrNoItem)
		if !ok {
			return
		}
		err := inventory.Delete(r.Context(), db, id, now())
		if errors.Is(err, inventory.ErrNoItem) {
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
