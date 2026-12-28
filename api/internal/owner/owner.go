// Package owner manages the salon owner's login and sessions.
package owner

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"
)

// The lowest cost OWASP recommends. Higher ones make logging in slow on a small server.
const bcryptCost = 10

// Set creates the owner's login, or replaces it and ends every session.
func Set(ctx context.Context, pool *pgxpool.Pool, email, password string) error {
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcryptCost)
	if err != nil {
		return fmt.Errorf("hash password: %w", err)
	}
	return pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `INSERT INTO owner (email, password_hash) VALUES ($1, $2)
			ON CONFLICT (only_row) DO UPDATE SET email = excluded.email, password_hash = excluded.password_hash`,
			normalize(email), string(hash)); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, "DELETE FROM sessions")
		return err
	})
}

// ErrWrongLogin means the email or the password is wrong. It does not say which.
var ErrWrongLogin = errors.New("wrong email or password")

// ErrNoSession means the token does not belong to a valid session.
var ErrNoSession = errors.New("no valid session")

// SessionLength is how long a login lasts.
const SessionLength = 30 * 24 * time.Hour

// Login checks the email and password and returns a new session token.
func Login(ctx context.Context, pool *pgxpool.Pool, now time.Time, email, password string) (string, error) {
	var savedEmail, hash string
	err := pool.QueryRow(ctx, "SELECT email, password_hash FROM owner").Scan(&savedEmail, &hash)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrWrongLogin
	}
	if err != nil {
		return "", err
	}
	// Compare the password even when the email is wrong, so both take equally long.
	wrongPassword := bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)) != nil
	if wrongPassword || normalize(email) != savedEmail {
		return "", ErrWrongLogin
	}
	if _, err := pool.Exec(ctx, "DELETE FROM sessions WHERE expires_at <= $1", now); err != nil {
		return "", err
	}
	token := rand.Text()
	// The login may have been replaced while the password was being compared. FOR SHARE waits for
	// a replacement in progress, so no session outlives it.
	tag, err := pool.Exec(ctx, `INSERT INTO sessions (token_hash, expires_at)
		SELECT $1, $2 FROM owner WHERE password_hash = $3 FOR SHARE`,
		hashToken(token), now.Add(SessionLength), hash)
	if err != nil {
		return "", err
	}
	if tag.RowsAffected() == 0 {
		return "", ErrWrongLogin
	}
	return token, nil
}

// Logout ends the session that token belongs to, if there is one.
func Logout(ctx context.Context, pool *pgxpool.Pool, token string) error {
	_, err := pool.Exec(ctx, "DELETE FROM sessions WHERE token_hash = $1", hashToken(token))
	return err
}

// Email returns the owner's email.
func Email(ctx context.Context, pool *pgxpool.Pool) (string, error) {
	var email string
	err := pool.QueryRow(ctx, "SELECT email FROM owner").Scan(&email)
	return email, err
}

// CheckSession returns ErrNoSession unless token belongs to a valid session.
func CheckSession(ctx context.Context, pool *pgxpool.Pool, now time.Time, token string) error {
	var valid bool
	err := pool.QueryRow(ctx, "SELECT EXISTS (SELECT FROM sessions WHERE token_hash = $1 AND expires_at > $2)",
		hashToken(token), now).Scan(&valid)
	if err == nil && !valid {
		return ErrNoSession
	}
	return err
}

func normalize(email string) string {
	return strings.ToLower(strings.TrimSpace(email))
}

func hashToken(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}
