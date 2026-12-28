package owner

import (
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// AccessLength is how long an access token lasts.
const AccessLength = 15 * time.Minute

// The salon has one owner, so every access token has the same subject.
const accessSubject = "owner"

// NewAccessToken returns a JWT that proves the owner is logged in. Nothing is stored, so it cannot
// be taken back: it works until it expires, even after a logout.
func NewAccessToken(secret []byte, now time.Time) (string, error) {
	return jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.RegisteredClaims{
		Subject:   accessSubject,
		IssuedAt:  jwt.NewNumericDate(now),
		ExpiresAt: jwt.NewNumericDate(now.Add(AccessLength)),
	}).SignedString(secret)
}

// CheckAccessToken returns an error unless token is an access token that has not expired.
func CheckAccessToken(secret []byte, now time.Time, token string) error {
	_, err := jwt.ParseWithClaims(token, &jwt.RegisteredClaims{},
		func(*jwt.Token) (any, error) { return secret, nil },
		jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}),
		jwt.WithExpirationRequired(),
		jwt.WithSubject(accessSubject),
		jwt.WithTimeFunc(func() time.Time { return now }))
	return err
}
