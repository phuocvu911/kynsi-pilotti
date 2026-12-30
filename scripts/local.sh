#!/bin/sh
# Does the work of the Makefile's targets: sh scripts/local.sh dev|owner|demo|stop
set -eu
cd "$(dirname "$0")/.."

# The database in compose.yaml.
docker_url='postgres://kynsi:kynsi-local-only@localhost:5432/kynsi?sslmode=disable'

fail() {
	echo "$*" >&2
	exit 1
}

need_go() {
	command -v go >/dev/null 2>&1 || fail 'Go is not installed, or not on PATH. See https://go.dev/dl/'
}

need_vp() {
	command -v vp >/dev/null 2>&1 && return
	for dir in "$HOME/.local/share/vite-plus/bin" "$HOME/.vite-plus/bin"; do
		if [ -x "$dir/vp" ]; then
			PATH="$dir:$PATH"
			return
		fi
	done
	fail 'Vite+ (the vp command) is not installed, or not on PATH. See https://viteplus.dev/guide/'
}

need_docker() {
	command -v docker >/dev/null 2>&1 ||
		fail 'Docker is not installed. Install it, or set DATABASE_URL to your own PostgreSQL.'
	docker info >/dev/null 2>&1 ||
		fail 'Docker is not running. Start it, or set DATABASE_URL to your own PostgreSQL.'
}

# Leaves DATABASE_URL pointing at a database that is ready. A DATABASE_URL that
# is already set is used as it is, without Docker.
database() {
	if [ -n "${DATABASE_URL:-}" ]; then
		own_database=yes
	else
		own_database=
		need_docker
		echo 'Starting the database...'
		docker compose up -d --wait || fail 'The database did not start. Docker says why above.'
		DATABASE_URL=$docker_url
	fi
	export DATABASE_URL
}

# Prints 1 if there is a login, 0 if not, and nothing if it can't tell.
count_owners() {
	query='SELECT count(*) FROM owner'
	if [ -z "$own_database" ]; then
		docker compose exec -T postgres psql -U kynsi -d kynsi -XAtc "$query" 2>/dev/null || true
	elif command -v psql >/dev/null 2>&1; then
		psql "$DATABASE_URL" -XwAtc "$query" 2>/dev/null || true
	fi
}

# Prints FEATHERLESS_API_KEY from the environment, or else from .env. Only that
# line of .env is read, and nothing in the file is run.
featherless_key() {
	if [ -n "${FEATHERLESS_API_KEY:-}" ]; then
		printf '%s' "$FEATHERLESS_API_KEY"
	elif [ -f .env ]; then
		# The line may start with "export" and end with a comment.
		sed -n 's/^[[:space:]]*\(export[[:space:]][[:space:]]*\)\{0,1\}FEATHERLESS_API_KEY[[:space:]]*=//p' .env |
			tail -n 1 | tr -d '\r' |
			sed -e 's/^[[:space:]]*"\([^"]*\)"[[:space:]]*\(#.*\)\{0,1\}$/\1/' -e t \
				-e "s/^[[:space:]]*'\\([^']*\\)'[[:space:]]*\\(#.*\\)\\{0,1\\}\$/\\1/" -e t \
				-e 's/[[:space:]]#.*$//' -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//'
	fi
}

port_free() { # port, variable that changes it
	command -v lsof >/dev/null 2>&1 || return 0
	if lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; then
		fail "Port $1 is already in use. If 'make dev' is running elsewhere, stop it there first. Otherwise run: make dev $2=$(($1 + 1))"
	fi
}

# Each server runs in its own process group, so that stopping it also stops
# whatever it started.
running() { # process group
	[ -n "$1" ] && kill -0 -- "-$1" 2>/dev/null
}

stop_servers() {
	trap '' INT TERM HUP
	for group in $api $web; do
		kill -TERM -- "-$group" 2>/dev/null || true
	done
	# The API waits up to 20 seconds for requests in progress.
	tries=0
	while running "$api" || running "$web"; do
		tries=$((tries + 1))
		if [ "$tries" -gt 250 ]; then
			for group in $api $web; do
				kill -KILL -- "-$group" 2>/dev/null || true
			done
			break
		fi
		sleep 0.1
	done
	rm -rf "$build"
}

dev() {
	port=${PORT:-8080}
	web_port=${WEB_PORT:-5173}
	need_go
	need_vp
	port_free "$port" PORT
	port_free "$web_port" WEB_PORT
	database
	# Only the API gets the key: it is taken out of what the other programs see.
	scan_key=$(featherless_key)
	unset FEATHERLESS_API_KEY

	stamp=web/node_modules/.modules.yaml
	if [ ! -f "$stamp" ] || [ web/pnpm-lock.yaml -nt "$stamp" ]; then
		echo 'Installing the web app'"'"'s dependencies...'
		(cd web && vp install) || fail 'vp install failed. The reason is above.'
		touch "$stamp"
	fi

	api=
	web=
	build=$(mktemp -d)
	trap stop_servers EXIT
	trap 'exit 0' INT
	trap 'exit 143' TERM
	trap 'exit 129' HUP

	# Built first and run directly: "go run" would not pass a stop signal on.
	echo 'Building the API...'
	(cd api && go build -o "$build/server" ./cmd/server) || fail 'The API did not build. The reason is above.'

	# A secret of this run's own, as the API also answers other computers on the network.
	JWT_SECRET=${JWT_SECRET:-$(head -c 32 /dev/urandom | base64)}

	set -m
	PORT=$port JWT_SECRET=$JWT_SECRET ALLOW_HTTP_COOKIES=true FEATHERLESS_API_KEY=$scan_key "$build/server" </dev/null &
	api=$!
	(cd web && API_URL="http://localhost:$port" exec vp dev --port "$web_port" --strictPort --clearScreen false) </dev/null &
	web=$!
	set +m

	ready=
	while :; do
		kill -0 "$api" 2>/dev/null || fail 'The API stopped, so the web app is stopped too. The reason is above.'
		kill -0 "$web" 2>/dev/null || fail 'The web app stopped, so the API is stopped too. The reason is above.'
		if [ -z "$ready" ] &&
			curl -fs -o /dev/null "http://localhost:$port/healthz" 2>/dev/null &&
			curl -s -o /dev/null "http://localhost:$web_port/" 2>/dev/null; then
			ready=yes
			echo
			echo "Ready: open http://localhost:$web_port   (Ctrl+C stops it)"
			[ -n "$scan_key" ] || echo 'Receipt scanning is off until FEATHERLESS_API_KEY is in .env.'
			case $(count_owners) in
			0) echo 'There is no login yet. The app asks you to create it.' ;;
			1) ;;
			*) echo 'If there is no login yet, the app asks you to create it.' ;;
			esac
			echo
		fi
		sleep 1
	done
}

owner() {
	need_go
	database
	email=${OWNER_EMAIL:-}
	if [ -z "$email" ]; then
		printf "The owner's email: "
		read -r email || fail 'No email given.'
	fi
	# set-owner asks for the password itself, so it is never an argument.
	cd api && exec go run ./cmd/set-owner -email "$email"
}

demo() {
	need_go
	database
	cd api && exec go run ./cmd/sample-data
}

stop() {
	need_docker
	docker compose stop
}

case ${1:-} in
dev | owner | demo | stop) "$1" ;;
*) fail 'Use: make dev, make owner, make demo or make stop' ;;
esac
