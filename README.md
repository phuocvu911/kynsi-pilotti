# kynsi-pilotti

A private business tool for the owner of one nail salon in Finland. It handles employee splits, rent invoices and a VAT estimate, then profit and inventory. Bookings stay in Timma.

- [Version 1 plan](docs/plan.md): scope, build order and open questions
- [Tasks](docs/tasks.md): what is being built now
- [Glossary](GLOSSARY.md): salon terms used in the code
- [CLAUDE.md](CLAUDE.md): how code is written and reviewed

The Go API lives in `api/` and the React app in `web/`. Each has its own README with setup commands.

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
