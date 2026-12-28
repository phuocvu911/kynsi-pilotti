// Command set-owner creates the owner's login, or replaces it and logs out every device.
package main

import (
	"bufio"
	"context"
	"errors"
	"flag"
	"fmt"
	"net/mail"
	"os"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/term"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/db"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/owner"
)

// Bcrypt reads at most 72 bytes.
const minPassword, maxPassword = 12, 72

func main() {
	email := flag.String("email", "", "the owner's email")
	flag.Parse()
	if err := run(context.Background(), *email); err != nil {
		fmt.Fprintln(os.Stderr, "set-owner:", err)
		os.Exit(1)
	}
	fmt.Println("The owner can now log in. Any earlier sessions have ended.")
}

func run(ctx context.Context, email string) error {
	if address, err := mail.ParseAddress(email); err != nil || address.Address != email {
		return errors.New("give the owner's email with -email")
	}
	databaseURL := os.Getenv("DATABASE_URL")
	if databaseURL == "" {
		return errors.New("DATABASE_URL is not set (see api/README.md)")
	}
	password, err := readPassword()
	if err != nil {
		return err
	}
	if len(password) < minPassword || len(password) > maxPassword {
		return fmt.Errorf("the password must be %d to %d bytes long", minPassword, maxPassword)
	}

	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		return fmt.Errorf("parse DATABASE_URL: %w", err)
	}
	defer pool.Close()
	if err := db.Migrate(ctx, pool); err != nil {
		return fmt.Errorf("migrate database: %w", err)
	}
	return owner.Set(ctx, pool, email, password)
}

// readPassword asks for the password twice, or reads one line when input is piped.
func readPassword() (string, error) {
	stdin := int(os.Stdin.Fd())
	if !term.IsTerminal(stdin) {
		line, err := bufio.NewReader(os.Stdin).ReadString('\n')
		if err != nil && line == "" {
			return "", fmt.Errorf("read password: %w", err)
		}
		return strings.TrimRight(line, "\r\n"), nil
	}
	var answers [2]string
	for i, prompt := range []string{"New password: ", "Repeat password: "} {
		fmt.Fprint(os.Stderr, prompt)
		answer, err := term.ReadPassword(stdin)
		fmt.Fprintln(os.Stderr)
		if err != nil {
			return "", fmt.Errorf("read password: %w", err)
		}
		answers[i] = string(answer)
	}
	if answers[0] != answers[1] {
		return "", errors.New("the passwords do not match")
	}
	return answers[0], nil
}
