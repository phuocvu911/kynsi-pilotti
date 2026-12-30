package httpapi

import (
	"errors"
	"io"
	"log/slog"
	"net/http"
	"time"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/months"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/receipts"
)

// A phone's photo can be made this small and still be read.
const maxPhotoBytes = 4 << 20

// A scan takes longer than the server's own timeouts allow, so it has its own.
const (
	// For the photo to arrive.
	uploadTime = 30 * time.Second
	// For the rest around it: an answer about the photo, or about the model's time.
	spareTime = 15 * time.Second
)

// Reads a photo of a receipt, to fill in a cost. Nothing is stored.
func scanReceipt(scanner receipts.Scanner, now func() time.Time) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if scanner.Key == "" {
			writeError(w, http.StatusServiceUnavailable, "receipt scanning is not set up")
			return
		}
		// Before the body is read: the photo may be slow to arrive, and a read
		// deadline that passes then also gives up the request. The network's clock
		// is the real one, not now.
		connection, start := http.NewResponseController(w), time.Now()
		if err := errors.Join(connection.SetReadDeadline(start.Add(uploadTime)),
			connection.SetWriteDeadline(start.Add(uploadTime+spareTime))); err != nil {
			internalError(w, r, err)
			return
		}
		photo, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxPhotoBytes))
		if _, ok := errors.AsType[*http.MaxBytesError](err); ok {
			writeError(w, http.StatusRequestEntityTooLarge, "the photo must be at most 4 MB")
			return
		}
		if err != nil {
			writeError(w, http.StatusBadRequest, "the photo did not arrive; try again")
			return
		}
		// The bytes say what it is, not the request.
		contentType := http.DetectContentType(photo)
		if contentType != "image/jpeg" && contentType != "image/png" && contentType != "image/webp" {
			writeError(w, http.StatusBadRequest, "send a JPEG, PNG or WebP photo")
			return
		}
		// The model's time starts now, however long the photo took.
		if err := connection.SetWriteDeadline(time.Now().Add(receipts.Timeout + spareTime)); err != nil {
			internalError(w, r, err)
			return
		}
		receipt, err := scanner.Scan(r.Context(), photo, contentType, months.Today(now()))
		upstream, failed := errors.AsType[*receipts.UpstreamError](err)
		switch {
		case err == nil:
			writeJSON(w, http.StatusOK, receipt)
		case errors.Is(err, receipts.ErrNothingRead):
			writeError(w, http.StatusUnprocessableEntity, err.Error())
		case failed && r.Context().Err() != nil:
			// The client left, which stopped the call. Nothing failed, and no one waits.
		case failed:
			slog.ErrorContext(r.Context(), "receipt scan failed", "status", upstream.Status,
				"code", upstream.Code, "type", upstream.Type, "error", upstream)
			// Not the status of Featherless: its 401 would end the owner's login in the app.
			writeError(w, http.StatusBadGateway, "the photo could not be read now; try again")
		default:
			internalError(w, r, err)
		}
	}
}
