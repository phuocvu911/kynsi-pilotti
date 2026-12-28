# Skills

A skill is a set of instructions that Claude Code follows for one kind of work. These are the ones this project is built with. They are here so that anyone reading the repository can see how the work is done, and Claude Code finds them by itself when it is opened in this repository.

Other people wrote them. Each folder has its author's license.

| Skill | What this project uses it for | Source | License |
| --- | --- | --- | --- |
| [`grill-me`](grill-me/SKILL.md) and [`grilling`](grilling/SKILL.md) | Questioning the plan before anything was built. The first one starts the second | [mattpocock/skills](https://github.com/mattpocock/skills) 1.3.1 | MIT |
| [`tdd`](tdd/SKILL.md) | Writing each failing test before its code | [mattpocock/skills](https://github.com/mattpocock/skills) 1.3.1 | MIT |
| [`ui-ux-pro-max`](ui-ux-pro-max/SKILL.md) | Designing the screens | [nextlevelbuilder/ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) 2.15.0 | MIT |
| [`engineering-code-review`](engineering-code-review/SKILL.md) | The review of every pull request by a separate agent | [anthropics/knowledge-work-plugins](https://github.com/anthropics/knowledge-work-plugins/tree/main/engineering), engineering 1.2.1 | Apache 2.0 |
| [`writing-for-agents`](writing-for-agents/SKILL.md) | Writing `CLAUDE.md` | [mattpocock/skills](https://github.com/mattpocock/skills) 1.3.1 | MIT |

The first login screen was made with Anthropic's `frontend-design` skill. `ui-ux-pro-max` replaced it the same day, so it isn't here.

## Tools that are not skills

A skill is text that Claude Code reads. These are programs that do the work, and each is set up in its own part of the repository:

- **Playwright** runs the browser tests in `web/e2e/`.
- **Vite+** builds, formats and checks the web app, and **golangci-lint** checks the Go code.
- **GitHub Actions** runs all of those on every pull request.

## Differences from the originals

- `engineering-code-review` is called `code-review` in its plugin. It has a longer name here because Claude Code has a `/code-review` of its own.
- `tdd` and `grilling` each have one more sentence than version 1.3.1 on GitHub.
- `ui-ux-pro-max` has details about its installation at the top of `SKILL.md`.
- `tdd` mentions a skill called `codebase-design`, which this project hasn't used, so it isn't here.
