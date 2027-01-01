package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/inventory"
)

const sendOrderDetails = "send supplierId, safetyStock, canOrderPoint, targetLevel, packSize, " +
	"packPriceCents and flammable as JSON"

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
			writeError(w, http.StatusBadRequest, "send name, kind, count and reorderPoint as JSON")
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
		alertPoint, err := inventory.Save(r.Context(), db, body.Item, now())
		switch {
		case err == nil:
			writeJSON(w, http.StatusOK, map[string]*int{"alertPoint": alertPoint})
		case errors.Is(err, inventory.ErrInvalidName), errors.Is(err, inventory.ErrInvalidKind),
			errors.Is(err, inventory.ErrInvalidUnit), errors.Is(err, inventory.ErrInvalidCount),
			errors.Is(err, inventory.ErrInvalidReorderPoint), errors.Is(err, inventory.ErrNoReorderPoint):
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

func enterMovement(db *pgxpool.Pool, now func() time.Time) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, ok := idInPath(w, r, inventory.ErrNoItem)
		if !ok {
			return
		}
		// The app makes the key, a UUID like the ids.
		key := r.PathValue("key")
		if !uuidPattern.MatchString(key) {
			writeError(w, http.StatusNotFound, inventory.ErrNoItem.Error())
			return
		}
		var entry inventory.Entry
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes)).Decode(&entry); err != nil {
			writeError(w, http.StatusBadRequest, "send reason with counted or quantity as JSON")
			return
		}
		err := inventory.Enter(r.Context(), db, id, key, entry, now())
		switch {
		case err == nil:
			w.WriteHeader(http.StatusNoContent)
		case errors.Is(err, inventory.ErrInvalidReason), errors.Is(err, inventory.ErrInvalidCounted),
			errors.Is(err, inventory.ErrInvalidQuantity), errors.Is(err, inventory.ErrBelowLimit):
			writeError(w, http.StatusBadRequest, err.Error())
		case errors.Is(err, inventory.ErrNoItem):
			writeError(w, http.StatusNotFound, err.Error())
		case errors.Is(err, inventory.ErrKeyUsed):
			writeError(w, http.StatusConflict, err.Error())
		default:
			internalError(w, r, err)
		}
	}
}

func saveOrderDetails(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, ok := idInPath(w, r, inventory.ErrNoItem)
		if !ok {
			return
		}
		var body struct {
			inventory.OrderDetails
			// Hide the fields in OrderDetails, to notice when they are missing: 0 and false are valid.
			SafetyStock    *int   `json:"safetyStock"`
			CanOrderPoint  *int   `json:"canOrderPoint"`
			TargetLevel    *int   `json:"targetLevel"`
			PackSize       *int   `json:"packSize"`
			PackPriceCents *int64 `json:"packPriceCents"`
			Flammable      *bool  `json:"flammable"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes)).Decode(&body); err != nil {
			writeError(w, http.StatusBadRequest, sendOrderDetails)
			return
		}
		var missing error
		switch {
		case !uuidPattern.MatchString(body.SupplierID):
			missing = inventory.ErrNoSupplier
		case body.SafetyStock == nil:
			missing = inventory.ErrInvalidSafetyStock
		case body.CanOrderPoint == nil:
			missing = inventory.ErrInvalidCanOrderPoint
		case body.TargetLevel == nil:
			missing = inventory.ErrInvalidTargetLevel
		case body.PackSize == nil:
			missing = inventory.ErrInvalidPackSize
		case body.PackPriceCents == nil:
			missing = inventory.ErrInvalidPackPrice
		case body.Flammable == nil:
			missing = inventory.ErrInvalidFlammable
		}
		if missing != nil {
			writeError(w, http.StatusBadRequest, missing.Error())
			return
		}
		details := body.OrderDetails
		details.SafetyStock, details.CanOrderPoint = *body.SafetyStock, *body.CanOrderPoint
		details.TargetLevel, details.PackSize = *body.TargetLevel, *body.PackSize
		details.PackPriceCents, details.Flammable = *body.PackPriceCents, *body.Flammable
		err := inventory.SetOrderDetails(r.Context(), db, id, details)
		switch {
		case err == nil:
			w.WriteHeader(http.StatusNoContent)
		case errors.Is(err, inventory.ErrNoSupplier), errors.Is(err, inventory.ErrNoOrderDetails),
			errors.Is(err, inventory.ErrInvalidSafetyStock), errors.Is(err, inventory.ErrInvalidCanOrderPoint),
			errors.Is(err, inventory.ErrInvalidTargetLevel), errors.Is(err, inventory.ErrInvalidPackSize),
			errors.Is(err, inventory.ErrInvalidPackPrice), errors.Is(err, inventory.ErrInvalidGelSystem):
			writeError(w, http.StatusBadRequest, err.Error())
		case errors.Is(err, inventory.ErrNoItem):
			writeError(w, http.StatusNotFound, err.Error())
		default:
			internalError(w, r, err)
		}
	}
}

func clearOrderDetails(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, ok := idInPath(w, r, inventory.ErrNoItem)
		if !ok {
			return
		}
		err := inventory.ClearOrderDetails(r.Context(), db, id)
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
