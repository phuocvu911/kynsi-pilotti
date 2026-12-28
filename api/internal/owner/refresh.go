package owner

import (
	"context"
	"crypto/sha256"
	"errors"
	"log/slog"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// RefreshLength is how long a refresh token lasts.
const RefreshLength = 30 * 24 * time.Hour

// ErrLoginEnded means the token does not belong to a login that is still going.
var ErrLoginEnded = errors.New("log in again")

// Refresh uses up a refresh token and returns the next one. A token that was used before may be
// stolen, and there is no telling who sent it, so that ends the whole login.
func Refresh(ctx context.Context, pool *pgxpool.Pool, now time.Time, token string) (string, error) {
	next := newRefreshToken()
	ended := false
	err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		// Locking the login makes its refreshes take turns. Otherwise one that is under way could
		// outlive the login, or deadlock with the delete below.
		var loginID int64
		err := tx.QueryRow(ctx, `SELECT logins.id FROM logins JOIN refresh_tokens ON login_id = logins.id
			WHERE token_hash = $1 AND expires_at > $2 FOR UPDATE OF logins`, hashToken(token), now).Scan(&loginID)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrLoginEnded
		}
		if err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, "UPDATE refresh_tokens SET used_at = $1 WHERE token_hash = $2 AND used_at IS NULL",
			now, hashToken(token))
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			// Returning an error here would undo the delete.
			ended = true
			_, err := tx.Exec(ctx, "DELETE FROM logins WHERE id = $1", loginID)
			return err
		}
		if _, err := tx.Exec(ctx, "DELETE FROM refresh_tokens WHERE login_id = $1 AND expires_at <= $2",
			loginID, now); err != nil {
			return err
		}
		return saveRefreshToken(ctx, tx, now, loginID, next)
	})
	if err != nil {
		return "", err
	}
	if ended {
		slog.WarnContext(ctx, "a used refresh token was sent again, so its login was ended")
		return "", ErrLoginEnded
	}
	return next, nil
}

// Logout ends the login that a refresh token belongs to, if there is one.
func Logout(ctx context.Context, pool *pgxpool.Pool, token string) error {
	_, err := pool.Exec(ctx, `DELETE FROM logins WHERE id =
		(SELECT login_id FROM refresh_tokens WHERE token_hash = $1)`, hashToken(token))
	return err
}

// A version 4 UUID has 122 random bits, too many to guess.
func newRefreshToken() string {
	return uuid.NewV4().String()
}

func saveRefreshToken(ctx context.Context, tx pgx.Tx, now time.Time, loginID int64, token string) error {
	_, err := tx.Exec(ctx, "INSERT INTO refresh_tokens (token_hash, login_id, expires_at) VALUES ($1, $2, $3)",
		hashToken(token), loginID, now.Add(RefreshLength))
	return err
}

func hashToken(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}
