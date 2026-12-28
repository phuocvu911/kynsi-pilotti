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
DATABASE_URL='postgres://kynsi:kynsi-local-only@localhost:5432/kynsi?sslmode=disable' go run ./cmd/server
curl http://localhost:8080/healthz
```

`PORT` changes the port from 8080.

## Test

```sh
TEST_DATABASE_URL='postgres://kynsi:kynsi-local-only@localhost:5432/kynsi_test?sslmode=disable' go test -race ./...
```

## Lint and format

```sh
go run github.com/golangci/golangci-lint/v2/cmd/golangci-lint@v2.16.0 run ./...  # also fails on unformatted files
go run github.com/golangci/golangci-lint/v2/cmd/golangci-lint@v2.16.0 fmt        # rewrite files with gofumpt
```
