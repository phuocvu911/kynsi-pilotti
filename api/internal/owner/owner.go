// Package owner manages the salon owner's account and logins.
package owner

import (
	"context"
	"errors"
	"fmt"
	"net/mail"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"
)

// The lowest cost OWASP recommends. Higher ones make logging in slow on a small server.
const bcryptCost = 10

// Bcrypt reads at most 72 bytes.
const minPassword, maxPassword = 12, 72

var (
	// ErrInvalidEmail means the email is not a bare email address.
	ErrInvalidEmail = errors.New("give a valid email address")
	// ErrInvalidPassword means the password is too short or too long.
	ErrInvalidPassword = fmt.Errorf("the password must be %d to %d bytes long", minPassword, maxPassword)
)

// CheckEmail returns ErrInvalidEmail unless email is an address and nothing else, such as a name.
func CheckEmail(email string) error {
	if address, err := mail.ParseAddress(email); err != nil || address.Address != email {
		return ErrInvalidEmail
	}
	return nil
}

// CheckPassword returns ErrInvalidPassword unless the password has an allowed length.
func CheckPassword(password string) error {
	if len(password) < minPassword || len(password) > maxPassword {
		return ErrInvalidPassword
	}
	return nil
}

// Set creates the owner's login, or replaces it and ends every login.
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
		_, err := tx.Exec(ctx, "DELETE FROM logins")
		return err
	})
}

// ErrOwnerExists means the owner's login has been made, so nobody can register.
var ErrOwnerExists = errors.New("the salon already has a login")

// Register makes the owner's login, if there is none, and returns a refresh token, which logs the
// owner in.
func Register(ctx context.Context, pool *pgxpool.Pool, now time.Time, email, password string) (string, error) {
	email = normalize(email)
	if err := CheckEmail(email); err != nil {
		return "", err
	}
	if err := CheckPassword(password); err != nil {
		return "", err
	}
	// So that a closed registration can't be used to keep the server busy hashing. The insert below
	// is what guards the owner.
	exists, err := Exists(ctx, pool)
	if err != nil {
		return "", err
	}
	if exists {
		return "", ErrOwnerExists
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcryptCost)
	if err != nil {
		return "", fmt.Errorf("hash password: %w", err)
	}
	token := newRefreshToken()
	err = pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `INSERT INTO owner (email, password_hash) VALUES ($1, $2)
			ON CONFLICT (only_row) DO NOTHING`, email, string(hash))
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrOwnerExists
		}
		return startLogin(ctx, tx, now, token)
	})
	if err != nil {
		return "", err
	}
	return token, nil
}

// ErrWrongLogin means the email or the password is wrong. It does not say which.
var ErrWrongLogin = errors.New("wrong email or password")

// Login checks the email and password and returns a new refresh token.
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
	token := newRefreshToken()
	err = pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		// The password may have been replaced while it was being compared. FOR SHARE waits for a
		// replacement in progress, so no login outlives it.
		err := tx.QueryRow(ctx, "SELECT FROM owner WHERE password_hash = $1 FOR SHARE", hash).Scan()
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrWrongLogin
		}
		if err != nil {
			return err
		}
		// Only after locking the owner, like Set does, or the two could deadlock.
		if _, err := tx.Exec(ctx, `DELETE FROM logins WHERE NOT EXISTS
			(SELECT FROM refresh_tokens WHERE login_id = logins.id AND expires_at > $1)`, now); err != nil {
			return err
		}
		return startLogin(ctx, tx, now, token)
	})
	if err != nil {
		return "", err
	}
	return token, nil
}

// startLogin saves a new login that token keeps going.
func startLogin(ctx context.Context, tx pgx.Tx, now time.Time, token string) error {
	var loginID int64
	if err := tx.QueryRow(ctx, "INSERT INTO logins DEFAULT VALUES RETURNING id").Scan(&loginID); err != nil {
		return err
	}
	return saveRefreshToken(ctx, tx, now, loginID, token)
}

// Exists says whether the owner's login has been made.
func Exists(ctx context.Context, pool *pgxpool.Pool) (bool, error) {
	var exists bool
	err := pool.QueryRow(ctx, "SELECT EXISTS (SELECT FROM owner)").Scan(&exists)
	return exists, err
}

// Email returns the owner's email.
func Email(ctx context.Context, pool *pgxpool.Pool) (string, error) {
	var email string
	err := pool.QueryRow(ctx, "SELECT email FROM owner").Scan(&email)
	return email, err
}

func normalize(email string) string {
	return strings.ToLower(strings.TrimSpace(email))
}
