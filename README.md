# kynsi-pilotti

A private business tool for the owner of one nail salon in Finland. It handles employee splits, rent invoices and a VAT estimate, then profit and inventory. Bookings stay in Timma.

- [Version 1 plan](docs/plan.md): scope, build order and open questions
- [Tasks](docs/tasks.md): what is being built now
- [Glossary](GLOSSARY.md): salon terms used in the code
- [CLAUDE.md](CLAUDE.md): how code is written and reviewed

The Go API lives in `api/` and the React app in `web/`. Each has its own README with more about its commands.

## Run it locally

You need:

- [Go](https://go.dev/dl/) 1.27 or newer
- [Vite+](https://viteplus.dev/guide/), the `vp` command. It reads the Node.js version from `web/.node-version` and the pnpm version from `web/package.json`.
- PostgreSQL 18, through Docker or installed on your computer
- `make`, which comes with Apple's command line tools

At the top of the repository, with Docker running:

```sh
make dev
```

It starts the database, installs the web app's dependencies when needed, and runs the API and the web app in one terminal. When it says it is ready, open <http://localhost:5173>. Ctrl+C stops the API and the web app.

The first time, press **Create your login** on the front page and enter your email and a password of 12 to 72 bytes. A plain letter or digit is one byte, and letters such as ä take more. It is the only login, and no email is sent.

| Command | What it does |
| --- | --- |
| `make` | lists these commands |
| `make dev` | runs the app |
| `make owner` | sets a new password, which logs out every device, or makes the login from the terminal. Give the login's own email, because the one you give replaces it |
| `make demo` | adds invented data to an empty database. Among other things it closes a month, which can't be opened again, and adds a correction to it. **Never use it on a database that will hold the salon's real data.** [The API's README](api/README.md#run) says what else it adds |
| `make stop` | stops the Docker database. Its data is kept |

If port 8080 or 5173 is taken, run for example `make dev PORT=8081 WEB_PORT=5174`.

To use your own PostgreSQL instead of Docker, make an empty database and set `DATABASE_URL`, with your server's user, password and port, in every terminal you run `make` in:

```sh
createdb kynsi
export DATABASE_URL='postgres://USER:PASSWORD@localhost:5432/kynsi?sslmode=disable'
```

### Receipt scans

The API can read a photo of a receipt to fill in a cost, with a model on [Featherless AI](https://featherless.ai). It needs a key from your account there. Copy `.env.example` to `.env`, which git ignores, put the key after `FEATHERLESS_API_KEY=`, and restart `make dev`. Without a key, everything else works.

### Without make

Start at the top of the repository.

1. Start the database. With Docker:

   ```sh
   docker compose up -d --wait
   export DATABASE_URL='postgres://kynsi:kynsi-local-only@localhost:5432/kynsi?sslmode=disable'
   ```

   Without Docker, start your own PostgreSQL, make an empty database, and change `DATABASE_URL` to your server's user, password and port:

   ```sh
   createdb kynsi
   export DATABASE_URL='postgres://USER:PASSWORD@localhost:5432/kynsi?sslmode=disable'
   ```

2. In the same terminal, go to the API's folder:

   ```sh
   cd api
   ```

   To try the app with invented data, run this now, on the empty database. Among other things it closes a month, which can't be opened again, and adds a correction to it. **Never use it on a database that will hold the salon's real data.** [The API's README](api/README.md#run) says what else it adds.

   ```sh
   go run ./cmd/sample-data
   ```

   Then start the API. It keeps the terminal busy until you stop it with Ctrl+C.

   ```sh
   JWT_SECRET=for-local-development-only-not-for-servers ALLOW_HTTP_COOKIES=true go run ./cmd/server
   ```

   The API doesn't read `.env` itself. To scan receipts, put your Featherless AI key in this terminal before you start the API:

   ```sh
   export FEATHERLESS_API_KEY=YOUR-KEY
   ```

3. In a second terminal, again from the top of the repository, start the web app:

   ```sh
   cd web
   vp install
   vp dev
   ```

4. Open <http://localhost:5173>, press **Create your login** and enter your email and a password of 12 to 72 bytes. A plain letter or digit is one byte, and letters such as ä take more. If that port is taken, `vp dev` prints the one it uses instead.

To set a new password later, or to make the login from the terminal, run this in `api/` with the same `DATABASE_URL`, with your email in place of `YOUR-EMAIL`. If there is a login already, give its own email, because the one you give replaces it. It asks twice for the password.

```sh
go run ./cmd/set-owner -email YOUR-EMAIL
```

## Map of the code

[Graphify](https://github.com/Graphify-Labs/graphify) makes a map of the functions, files and tables, and how they are connected. With the commands below, it reads the code on your own computer and sends nothing out. The map isn't in the repository, so make it once after cloning, with [pipx](https://pipx.pypa.io):

```bash
pipx install "graphifyy[sql]"
graphify extract . --code-only
GRAPHIFY_BACKEND=none graphify cluster-only .
graphify hook install
git checkout .gitattributes
```

The package name really has two y's. The hook updates the map after every commit, merge and branch switch. The last line undoes a setting that is only needed when the map is in git.

Keep `GRAPHIFY_BACKEND=none`. Without it, `cluster-only` can ask an AI model to name the groups in the map, which sends it names of functions, files and settings. `graphify label` does the same, so don't run it.

Open `graphify-out/graph.html` in a browser to look around, or ask from the command line:

```bash
graphify affected "formatEuros"
graphify query "how is a share calculated"
```

`affected` lists what uses a function, so ask it before you change one. `query` finds a place to start in code you don't know. If the map may be old, for example after changes you haven't committed, run `graphify extract . --code-only` again first.

The map misses some connections: in a check on 29 December 2026, about 1 in 10 functions had no caller in it although the code calls them. No result doesn't mean that nothing uses a function.
