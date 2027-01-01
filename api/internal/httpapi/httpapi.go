// Package httpapi is the HTTP API.
package httpapi

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/receipts"
)

// Config changes how the API runs. JWTSecret is required; the other zero values are right for production.
type Config struct {
	// JWTSecret signs the access tokens. Anyone who knows it can log in as the owner.
	JWTSecret []byte
	// Now replaces the clock.
	Now func() time.Time
	// AllowHTTPCookies lets the login cookies travel over plain HTTP, for local development.
	AllowHTTPCookies bool
	// FeatherlessKey reads photos of receipts with Featherless AI. Empty turns scanning off.
	FeatherlessKey string
	// FeatherlessURL is where Featherless AI's API is.
	FeatherlessURL string
}

// New returns the API handler backed by db.
func New(db *pgxpool.Pool, config Config) http.Handler {
	if config.Now == nil {
		config.Now = time.Now
	}
	if config.FeatherlessURL == "" {
		config.FeatherlessURL = receipts.FeatherlessURL
	}
	scanner := receipts.Scanner{Key: config.FeatherlessKey, URL: config.FeatherlessURL}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", healthz(db))
	mux.HandleFunc("GET /api/registration", registration(db))
	mux.HandleFunc("POST /api/register", register(db, config))
	mux.HandleFunc("POST /api/login", login(db, config))
	mux.HandleFunc("POST /api/logout", logout(db, config))
	mux.HandleFunc("POST /api/refresh", refresh(db, config))

	// Everything else under /api needs a login.
	private := http.NewServeMux()
	private.HandleFunc("GET /api/me", me(db))
	private.HandleFunc("GET /api/workers", listWorkers(db))
	private.HandleFunc("POST /api/workers", addWorker(db))
	private.HandleFunc("PUT /api/workers/{workerID}", renameWorker(db))
	private.HandleFunc("PUT /api/workers/{workerID}/last-day", removeWorker(db, config.Now))
	private.HandleFunc("GET /api/workers/{workerID}/record", workerRecord(db))
	private.HandleFunc("GET /api/sales/{day}", listSales(db))
	private.HandleFunc("PUT /api/sales/{day}/{workerID}", saveSales(db))
	private.HandleFunc("GET /api/splits", listSplits(db))
	private.HandleFunc("PUT /api/splits/{day}/{workerID}", saveSplit(db))
	private.HandleFunc("DELETE /api/splits/{day}/{workerID}", deleteSplit(db))
	private.HandleFunc("GET /api/shares/{month}", listShares(db))
	private.HandleFunc("GET /api/vat/{month}", estimateVAT(db))
	private.HandleFunc("GET /api/employer-cost-rates", listEmployerCostRates(db))
	private.HandleFunc("PUT /api/employer-cost-rates/{day}", saveEmployerCostRate(db))
	private.HandleFunc("DELETE /api/employer-cost-rates/{day}", deleteEmployerCostRate(db))
	private.HandleFunc("GET /api/profit/{month}", estimateProfit(db))
	private.HandleFunc("GET /api/closed-months", closedMonths(db))
	private.HandleFunc("PUT /api/closed-months/{month}", closeMonth(db, config.Now))
	private.HandleFunc("GET /api/corrections/{month}", listCorrections(db))
	private.HandleFunc("PUT /api/corrections/{id}", saveCorrection(db))
	private.HandleFunc("DELETE /api/corrections/{id}", deleteCorrection(db))
	private.HandleFunc("GET /api/costs/{month}", listCosts(db))
	private.HandleFunc("PUT /api/costs/{id}", saveCost(db))
	private.HandleFunc("DELETE /api/costs/{id}", deleteCost(db))
	private.HandleFunc("POST /api/receipt-scans", scanReceipt(scanner, config.Now))
	private.HandleFunc("GET /api/suppliers", listSuppliers(db))
	private.HandleFunc("PUT /api/suppliers/{id}", saveSupplier(db, config.Now))
	private.HandleFunc("DELETE /api/suppliers/{id}", deleteSupplier(db))
	private.HandleFunc("GET /api/inventory", listInventory(db))
	private.HandleFunc("PUT /api/inventory/{id}", saveItem(db, config.Now))
	private.HandleFunc("PUT /api/inventory/{id}/movements/{key}", enterMovement(db, config.Now))
	private.HandleFunc("PUT /api/inventory/{id}/order-details", saveOrderDetails(db))
	private.HandleFunc("DELETE /api/inventory/{id}/order-details", clearOrderDetails(db))
	private.HandleFunc("DELETE /api/inventory/{id}", deleteItem(db, config.Now))
	private.HandleFunc("GET /api/suggested-orders", listSuggestedOrders(db))
	private.HandleFunc("GET /api/business", getBusiness(db))
	private.HandleFunc("PUT /api/business", saveBusiness(db))
	private.HandleFunc("GET /api/renters", listRenters(db))
	private.HandleFunc("PUT /api/renters/{workerID}", saveRenter(db))
	private.HandleFunc("GET /api/invoices", listInvoices(db))
	private.HandleFunc("POST /api/invoices", createInvoice(db, config.Now))
	private.HandleFunc("GET /api/invoices/{number}/pdf", invoicePDF(db))
	private.HandleFunc("POST /api/invoices/{number}/credit", creditInvoice(db, config.Now))
	mux.Handle("/api/", requireOwner(config, private))
	return http.NewCrossOriginProtection().Handler(mux)
}

func healthz(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()

		status, body := http.StatusOK, `{"status":"ok"}`
		if err := db.Ping(ctx); err != nil {
			slog.ErrorContext(ctx, "health check: ping database", "error", err)
			status, body = http.StatusServiceUnavailable, `{"status":"unavailable"}`
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	}
}
