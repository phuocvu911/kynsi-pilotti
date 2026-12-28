# API

Go server for kynsi-pilotti. Run every command from `api/`.

## Database

```sh
docker compose -f ../compose.yaml up -d --wait
```

This starts PostgreSQL 18 on `127.0.0.1:5432` with the databases `kynsi` and `kynsi_test`. The credentials are for local development only.

`kynsi_test` is created only when the data volume is new. If it is missing:

```sh
docker compose -f ../compose.yaml exec postgres createdb -U kynsi kynsi_test
```

## Run

```sh
export DATABASE_URL='postgres://kynsi:kynsi-local-only@localhost:5432/kynsi?sslmode=disable'
go run ./cmd/set-owner -email owner@example.com   # asks for a password
ALLOW_HTTP_COOKIES=true go run ./cmd/server
curl http://localhost:8080/healthz
```

Both commands bring the database schema up to date first.

- `PORT` changes the port from 8080.
- `ALLOW_HTTP_COOKIES=true` lets login work without HTTPS. Use it only for local development.
- `set-owner` also replaces a forgotten password. It ends every session.

## Login

| Request | Answer |
| --- | --- |
| `POST /api/login` with `{"email", "password"}` | 204 and a session cookie for 30 days, or 401 |
| `POST /api/logout` | 204 |
| `GET /api/me` | 200 with `{"email"}`, or 401 |

Every other path under `/api/` answers 401 without a login. Add new routes to the private mux in `internal/httpapi/httpapi.go`.

## Workers

| Request | Answer |
| --- | --- |
| `GET /api/workers` | 200 with `{"workers": [{"id", "name", "kind"}]}` in alphabetical order |
| `POST /api/workers` with `{"name", "kind"}` | 201 with the worker, 400 if the name or kind is invalid, or 409 if the name is taken |

`kind` is `employee` or `chair_renter`. Two names that differ only in capital letters count as the same.

## Daily sales

| Request | Answer |
| --- | --- |
| `GET /api/sales/2026-12-28` | 200 with `{"sales": [{"workerId", "amountCents"}]}`, only for employees with a saved total, or 400 if the day is invalid |
| `PUT /api/sales/2026-12-28/{workerId}` with `{"amountCents"}` | 204, 400 if the day or amount is invalid, or 404 if there is no such employee |

Amounts include VAT, up to €100,000. Saving again replaces the total. A chair renter has no sales here, so answers 404.

## Schema

Add a numbered file to `internal/db/migrations/`. Never edit one that has been merged.

## Test

```sh
TEST_DATABASE_URL='postgres://kynsi:kynsi-local-only@localhost:5432/kynsi_test?sslmode=disable' go test -race ./...
```

## Lint and format

```sh
go run github.com/golangci/golangci-lint/v2/cmd/golangci-lint@v2.16.0 run ./...  # also fails on unformatted files
go run github.com/golangci/golangci-lint/v2/cmd/golangci-lint@v2.16.0 fmt        # rewrite files with gofumpt
```
