# kynsi-pilotti

A private tool for the owner of one nail salon in Finland. It replaces work the owner does by hand (employee splits, rent invoices, VAT), then adds profit and inventory. Bookings stay in Timma, a separate product.

- Read `docs/plan.md` before starting a feature: scope, build order, and the assumptions made for the owner.
- Read `GLOSSARY.md` before naming anything in code, tests or the UI.
- Before you change, remove or review code that other files use, ask the Graphify map what depends on it: `graphify extract . --code-only`, which brings the map up to date in seconds, then `graphify affected "NAME"`. Confirm with a text search, because the map misses some callers and every link between screens. For anything else, go straight to the files. `README.md` has the setup.
- The skills named here are in `.claude/skills/`. Its README lists their sources and licenses.

## Stack

- `api/`: Go backend with PostgreSQL. Lint and format with golangci-lint.
- `web/`: React with TypeScript, Tailwind CSS and shadcn/ui, run through Vite+ (`vp`). `vp check` formats, lints and type-checks. Import from `vite-plus` and `vite-plus/test`, and keep all tool config in `web/vite.config.ts`.

## How code is written

Write every feature and bug fix with the `/tdd` skill. Commit each failing test before the code that makes it pass, so the history shows it.

Design every frontend screen or UI change with the `/ui-ux-pro-max` skill, within the stack above. A worker agent given UI work loads it too.

Tests go only at seams Hoang has confirmed. For a new seam, propose it with what it catches and what it misses, wait for the answer, then record it here.

**Agreed seams:**

- **The Go HTTP API against real PostgreSQL**: login rules, amounts, database behaviour.
- **One full run in a phone-sized browser**: log in, enter a day's sales, reload, see them saved. It lives in `web/e2e/`; each new screen extends it.
- **A desktop-sized browser**: the sidebar and the layout from 1024 px wide, in `web/e2e/desktop.spec.ts`. It misses how it looks, and the forms, which are tested at phone size.

- **The stock and bundle calculations, as pure Go functions**: wrong sums and limits. It misses database and locking errors.
- **The scheduled jobs, with a fake clock and a fake mailer, against real PostgreSQL**: emails sent twice, missed or not retried. It misses real delivery.

React components have no tests of their own while they hold little logic.

Backend tests that need a database use real PostgreSQL. Expected money values are literals from the worked example under Money, ones Hoang supplies, or the sample month, whose results are worked out separately from the code. The owner's real month is checked outside the repository, so no real pay is committed.

## Git workflow

Divide every job into tasks small enough for a person to review in one sitting, listed in `docs/tasks.md`. Each task gets its own branch and one PR into `main`; never push to `main`. The branch is built from small commits that each hold one change.

Title PRs and commits `<type>[optional scope]: <description>`, for example `feat(sales): save a day's total per employee`. Allowed types:

- **feat**: A new feature
- **fix**: A bug fix
- **docs**: Documentation only changes
- **style**: Changes that do not affect the meaning of the code (white-space, formatting, etc)
- **refactor**: A code change that neither fixes a bug nor adds a feature
- **perf**: A code change that improves performance
- **test**: Adding missing tests or correcting existing tests
- **chore**: Changes to the build process or auxiliary tools and libraries such as documentation generation

Run the lint, format, build and test commands locally before opening a PR. CI runs only on PRs: it runs them again when a PR is opened and at each new commit on it, and GitHub refuses to merge until the `api`, `web` and `browser` checks pass. Renaming one of those jobs means updating the `protect-main` rule too, or no PR can be merged.

Opus thinks and Sonnet writes. Working on a task means these steps:

1. **Opus** decides the design and writes a brief: the goal, the design, the test cases, the files the worker owns, the files it must leave alone, the existing code to follow, the rules here that apply, and the commands that prove it is done. Naming the files saves every agent the search for them.
2. **A Sonnet worker agent** writes all code: the tests, the feature and every later fix. Start it with `model: "sonnet"`. Tasks that touch separate files can run at the same time, each with its own worker.
3. **Opus** checks the result against the brief and sends problems back to the same worker.
4. **A separate Sonnet agent**, also started with `model: "sonnet"`, reviews the diff with the `/engineering-code-review` skill. Opus decides which findings are real, and the worker fixes those. The review passes when the agent has seen the PR's latest commit and has no must-fix problem left, so send later fixes back to it.

Who merges depends on what the PR touches:

- **The database (a migration or a query) or payments (including splits, invoices and VAT)**: Hoang reviews and merges it. Once the review has passed, CI is green and the PR is not a draft, give Hoang the PR and the review result, and email Hoang with `gh workflow run ask-for-review.yml -f pr=NUMBER`. GitHub doesn't allow Hoang as reviewer, because Hoang's account opens the PRs.
- **Anything else**: merge it yourself once the review has passed and CI is green on that commit, then tell Hoang what was merged.

After a successful merge, the PR's branch is deleted. GitHub does that by itself; delete the local copy too. If another open PR is based on that branch, point it at `main` before merging.

## Money

- Store and calculate amounts as integer euro cents. Use exact arithmetic for VAT and percentages. Round only an amount that is shown or paid, and never calculate from a rounded one. Shares round once a month, an assumption in `docs/plan.md`.
- Sales are entered including VAT. Remove VAT first, then apply the split percentage.
- Worked example, 25.5% VAT and a 50% split: €100.00 with VAT, €79.68 without, €39.84 share.
- Split percentages have start dates that the owner sets. The VAT rate on sales and chair rent is fixed at 25.5%, and changes only by a migration that adds a rate with a start date. Either way, earlier months stay as they were.
- A closed month is read-only. Its corrections are entered in the next month, as entries of their own.
- A chair renter's sales are never salon revenue; only their rent is.

## Product limits

- One owner login and one salon.
- Store no customer data. Employee pay is personal data: keep it out of logs, fixtures and commits, and use invented names in tests.
- Host everything in the EU.
- Design for a phone first, in English. From 1024 px wide a sidebar replaces the tabs, and a new screen goes in the sidebar as well. Entering a day's sales should take under a minute.
- When a task depends on an assumption in `docs/plan.md`, build with it and make its number something the owner can change in the app. Ask Hoang if there is none.
