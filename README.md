# lowcode-starter

> AI-Assisted Development Starter Kit by [lowcode.agency](https://lowcode.agency)

## What is this?

A ready-to-clone starter kit that sets up your project with AI-assisted development best practices from day one. Compatible with **Cursor**, **Claude Code**, and **Codex**.

## Quick Start

```bash
# Clone the starter kit
git clone https://github.com/LowCode-Agency/lca_ai_starter_kit.git my-project
cd my-project

```

If you already have a project checkout, open it instead of cloning over it. In **Cursor** or **Claude Code**, start with `/init-project`. In **Codex**, open the repository and send `Run init-project.mdc in Codex.`, or invoke the repository skill `$init-project`. The Codex skill reads the same root wizard; importing a Cursor rule as a native Codex slash command is not required.

The wizard asks for your choices before installing skills or scaffolding the project.

## What's included?

### Rules (`.cursor/rules/`)
| Rule | Purpose |
|------|---------|
| `init-project` | Guided wizard to set up the entire project |
| `cursor-skill-install-location` | Ensures skills are in the correct directory |
| `transparency-report` | Reports which rules/skills/agents were used |
| `security-first` | Enforces security best practices |
| `quality-gate` | No task is done without passing lint, types, tests |
| `atomic-commits` | Conventional commits, one change per commit |
| `plan-execute-verify` | Think before coding, verify after |

### Skills
Installed dynamically based on your stack choice during `/init-project`.

### Agents
Created during setup based on your project needs:
- **Architect** — Reviews architectural decisions
- **Security** — Audits for vulnerabilities
- **Code Reviewer** — Enforces quality gate

## Compatible with

- **Cursor** — Rules in `.cursor/rules/`, skills in `.cursor/skills/`
- **Claude Code** — Rules in `CLAUDE.md`, skills in `.claude/skills/`, agents in `.claude/agents/`
- **Codex** — Rules in `AGENTS.md`, skills in `.agents/skills/`, custom agents in `.codex/agents/`

## Philosophy

- Security is not optional
- Every AI action must be transparent
- Quality gates prevent technical debt
- Skills and rules must be in the right place for the right tool
- Ask first, code second

## Contributing

PRs welcome. Keep rules concise, actionable, and tool-agnostic where possible.

## License

MIT
