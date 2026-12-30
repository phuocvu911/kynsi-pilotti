# kynsi-pilotti web

React, TypeScript, Tailwind CSS and shadcn/ui, run through [Vite+](https://viteplus.dev/guide/).

You need the `vp` command. Vite+ reads the Node.js version from `.node-version` and the pnpm version from `package.json`.

Run these from `web/`:

```sh
vp install         # install dependencies
vp dev             # dev server, http://localhost:5173
vp check           # format, lint and type check
vp check --fix     # fix what can be fixed
vp build           # production build into dist/
```

The dev server forwards `/api` to `http://localhost:8080`, path unchanged. `API_URL` changes the address.

Add a shadcn/ui component with `vp dlx shadcn@4.24.1 add <name>`, then run `vp check --fix`.

## Browser test

One run through the app in a phone-sized Chromium, and `e2e/desktop.spec.ts` in a desktop-sized one for the sidebar and the wide layout, against the real API and PostgreSQL. It starts both servers itself, and needs Go and the test database from `api/README.md`. The receipt scan test stands in for Featherless AI on port 8099. It empties that database, so it refuses one whose name does not end in `_test`.

```sh
vp exec playwright install chromium   # once
TEST_DATABASE_URL='postgres://kynsi:kynsi-local-only@localhost:5432/kynsi_test?sslmode=disable' vp run test
```

To use a Chromium browser you already have, skip the install and set `BROWSER_PATH` to its executable.
