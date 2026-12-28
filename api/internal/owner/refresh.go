package owner

import (
	"context"
	"crypto/sha256"
	"errors"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// RefreshLength is how long a refresh token lasts.
const RefreshLength = 30 * 24 * time.Hour

// ErrLoginEnded means the token does not belong to a login that is still going.
var ErrLoginEnded = errors.New("log in again")

// Refresh checks a refresh token.
func Refresh(ctx context.Context, pool *pgxpool.Pool, now time.Time, token string) error {
	err := pool.QueryRow(ctx, "SELECT FROM refresh_tokens WHERE token_hash = $1 AND expires_at > $2",
		hashToken(token), now).Scan()
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrLoginEnded
	}
	return err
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
