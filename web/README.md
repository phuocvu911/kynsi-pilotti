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

The dev server forwards `/api` to `http://localhost:8080`, path unchanged.

Add a shadcn/ui component with `vp dlx shadcn@4.24.1 add <name>`, then run `vp check --fix`.
