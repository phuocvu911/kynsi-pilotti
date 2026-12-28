package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/billing"
)

func getBusiness(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		business, err := billing.GetBusiness(r.Context(), db)
		if err != nil {
			internalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]*billing.Business{"business": business})
	}
}

func saveBusiness(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var business billing.Business
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes)).Decode(&business); err != nil {
			writeError(w, http.StatusBadRequest, "send the salon's details as JSON")
			return
		}
		answerBillingChange(w, r, billing.SaveBusiness(r.Context(), db, business))
	}
}

func listRenters(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		list, err := billing.ListRenters(r.Context(), db)
		if err != nil {
			internalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string][]billing.WorkerRenter{"renters": list})
	}
}

func saveRenter(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		workerID, err := strconv.ParseInt(r.PathValue("workerID"), 10, 64)
		if err != nil {
			writeError(w, http.StatusNotFound, billing.ErrNoRenter.Error())
			return
		}
		var body struct {
			billing.Renter
			// Hides the field in Renter, to notice when it is missing.
			ChargesVAT *bool `json:"chargesVat"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes)).Decode(&body); err != nil {
			writeError(w, http.StatusBadRequest, "send the renter's details as JSON")
			return
		}
		if body.ChargesVAT == nil {
			answerBillingChange(w, r, &billing.FieldError{Field: "chargesVat", Reason: "say whether VAT is added to the rent"})
			return
		}
		body.Renter.ChargesVAT = *body.ChargesVAT
		answerBillingChange(w, r, billing.SaveRenter(r.Context(), db, workerID, body.Renter))
	}
}

func answerBillingChange(w http.ResponseWriter, r *http.Request, err error) {
	if refused, ok := errors.AsType[*billing.FieldError](err); ok {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": refused.Reason, "field": refused.Field})
		return
	}
	switch {
	case err == nil:
		w.WriteHeader(http.StatusNoContent)
	case errors.Is(err, billing.ErrNoRenter):
		writeError(w, http.StatusNotFound, err.Error())
	default:
		internalError(w, r, err)
	}
}
