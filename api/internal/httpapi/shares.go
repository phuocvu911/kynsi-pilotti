package httpapi

import (
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/shares"
)

func listShares(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		month, err := time.Parse("2006-01", r.PathValue("month"))
		if err != nil {
			writeError(w, http.StatusBadRequest, "write the month as YYYY-MM")
			return
		}
		list, err := shares.ForMonth(r.Context(), db, month)
		if err != nil {
			internalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string][]shares.Share{"shares": list})
	}
}
