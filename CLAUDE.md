# lowcode-starter — AI-Assisted Development Starter Kit

> Maintained by lowcode.agency
> Compatible with: Cursor, Claude Code, Codex (see `AGENTS.md` for Codex entry)

Neste checkout, siga as [instruções do SGI](./AGENTS.md). Antes de planejar ou implementar qualquer mudança visual, leia e aplique a [skill de responsividade do New SGI](./.agents/skills/new-sgi-responsive-ui/SKILL.md). Antes de concluir, registre o que foi validado no desktop e no mobile.

## Purpose

This is a starter kit that bootstraps any new project with AI-assisted development best practices.
When a developer clones this repo and runs the init-project flow, the AI assistant walks them through
a guided wizard to configure the entire project — stack, security, testing, design, git strategy,
linting, and more — then installs the correct skills, rules, and agents automatically.

---

## Critical Rules (Always Active)

### 1. Skill Installation Location (Cursor)
When installing skills via `npx skills add ...`:
- Skills get installed to `.agents/skills/<skill-name>` by default
- This is the repository skill location for Codex, not the Cursor-specific destination
- Always copy installed skills to `.cursor/skills/<skill-name>`
- Verify `.cursor/skills/<skill-name>/SKILL.md` exists
- Remove a source copy only if it is temporary and not used by Codex; preserve tracked skills
- For Claude Code: skills stay in `.claude/skills/` (no move needed)

### 2. Transparency Report
At the end of EVERY completed task, feature, or request, include a brief report:
```
Rules applied: [list]
Skills used: [list or "none"]
Agents/Subagents used: [list or "none"]
```

### 3. Language
- All code comments, commit messages, and documentation in English
- Conversation with the developer in their preferred language (ask on init)

### 4. Atomic Commits
- Every commit must be atomic — one logical change per commit
- Use conventional commits format: `feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`

### 5. Security First
- Never commit secrets, API keys, or tokens
- Always use environment variables via `.env.local` (gitignored)
- Validate all user inputs server-side
- Use parameterized queries (no raw SQL)
- Review dependencies for known vulnerabilities before installing

### 6. Quality Gate
- No code is considered complete without:
  - Passing lint (zero errors)
  - Type checking (zero errors)
  - Relevant unit tests written
  - No known security issues

---

## Init-Project Wizard (`/init-project`)

When the developer says `/init-project`, read the root `init-project.mdc` and run that wizard. It is the source of truth for discovery, confirmation, and multi-tool setup. The abbreviated notes below are secondary and do not authorize commands before confirmation.

### Phase 0: Bootstrap

Follow the read-only preflight in `init-project.mdc`. Defer skill installation and scaffolding until the developer approves the plan.

### Phase 1: Discovery (ask these questions one at a time)

1. **Stack**: What framework? (Next.js / React Native / FastAPI / other)
2. **Language**: TypeScript or Python? (or both for full-stack)
3. **Styling**: Tailwind + shadcn/ui? Custom design system? Other?
4. **Database**: Supabase / PostgreSQL / MongoDB / other?
5. **Auth**: Supabase Auth / NextAuth / Clerk / custom?
6. **Git Strategy**: Trunk-based / Gitflow / GitHub Flow?
7. **Hosting**: Vercel / AWS / other?
8. **Testing**: Vitest + Playwright? Jest + Cypress? Pytest?
9. **Linting**: ESLint + Prettier? Biome? Custom?
10. **Developer Language**: What language should I communicate in? (pt-BR, en, es, etc.)
11. **Project Name**: What is the project name?
12. **Project Description**: Brief description of what we're building.

### Phase 2: Skill Discovery & Installation

Based on the answers, **use `find-skills` to search** and install relevant skills:

```bash
# Use find-skills to search by keyword based on chosen stack
find-skills search "nextjs"
find-skills search "supabase"
find-skills search "tailwind"
find-skills search "responsive design"
find-skills search "frontend design"
# Then install the best matches:
npx skills add <skill-name>
```

**Skill selection criteria:**
- Prefer skills with 500+ weekly downloads
- Check for known vulnerabilities (skip if flagged)
- Prefer official or well-maintained skills
- Always verify SKILL.md exists after installation

**After installing each skill:**
- If target is Cursor: move from `.agents/skills/` → `.cursor/skills/`
- If target is Claude Code: ensure they're in `.claude/skills/`
- If target includes Codex: keep `.agents/skills/<skill-name>/SKILL.md`
- Verify SKILL.md is present

### Phase 3: Rules Generation

Generate rules files based on the selected stack:

**For Cursor** → `.cursor/rules/*.mdc` files with frontmatter:
```yaml
---
description: [what this rule does]
alwaysApply: true|false
---
```

**For Claude Code** → Update this CLAUDE.md with stack-specific sections

Required rules for EVERY project:
- `cursor-skill-install-location` (Cursor only)
- `transparency-report`
- `atomic-commits`
- `security-first`
- `quality-gate`
- `plan-execute-verify`
- `english-only` (for code/docs)

Stack-specific rules (examples):
- Next.js → `nextjs-frontend`, `api-routes`, `nextjs-proxy` (Next.js 16+ proxy pattern — no middleware.ts)
- Supabase → `supabase-database`, `supabase-environments`, `supabase-zero-warnings`
- Git → `gitflow-branching` or `trunk-based`

### Phase 4: Agents Setup

Create specialized agents:

**architect** — Reviews architectural decisions against the defined stack
**security** — Audits code for security issues, env leaks, dependency vulnerabilities
**code-reviewer** — Reviews PRs for quality gate compliance
**context-engineer** — Maintains `.context/` directory with up-to-date project docs

For Cursor: agents go in `.cursor/rules/agent-*.mdc`
For Claude Code: agents go in `.claude/agents/`

### Phase 5: Project Scaffolding

Based on all answers:
1. Initialize the project with the chosen framework
2. Configure linting and formatting
3. Set up test infrastructure
4. Generate `.env.local.example` with **documented env vars** — grouped by service, with comments explaining where to get each value (cross-referenced with `your-turn.md`)
5. Configure CI/CD (GitHub Actions)
6. Generate README.md with setup instructions
7. Create initial `.context/architecture.md` documenting all decisions

### Phase 6: Verification

Run a final checklist:
- [ ] All skills installed in correct location
- [ ] All rules generated and valid
- [ ] All agents created
- [ ] Lint passes
- [ ] Git initialized with correct branching strategy
- [ ] `.env.local.example` created with per-var documentation
- [ ] `.gitignore` includes all sensitive files
- [ ] README.md generated
- [ ] Transparency report generated

### Phase 7: Your Turn (Manual Setup Document)

Generate `your-turn.md` — a comprehensive, English-language document listing every manual step the developer must complete before coding begins. Generate this Git-ignored file locally from the Phase 1 answers. See `init-project.mdc` Phase 7 for the full generation logic.

Key sections (conditional per stack):
- Quick Checklist (always)
- Database Setup (Supabase: dev + prod projects / PostgreSQL: migration tool guidance / MongoDB: Atlas clusters)
- Authentication Setup (provider-specific steps)
- Environment Variables (references `.env.local.example`)
- Hosting Setup (Vercel, AWS, etc.)
- GitHub & Git Strategy (repo linking, branch protection, Gitflow/Trunk-based)
- CI/CD Configuration (GitHub Secrets, branch protection rules)

Do NOT block the wizard for these steps — generate the doc and tell the developer to complete it when ready.

### Phase 8: PRD-Driven Customization (triggered by developer)

This phase is NOT automatic — it runs when the developer says **"Regenerate implementation.md from the PRD"** after filling in their real PRD.

When triggered:
1. Validate `docs/PRD.md` has real content (no remaining `{{PLACEHOLDER}}` values or empty sections)
2. Rewrite `implementation.md` with project-specific tasks derived from the real PRD features, data model, and NFRs
3. Update `AGENTS.md` — fill in Key Business Rules and Data Model sections from PRD
4. Add architecture decisions to `architecture-decisions.md`
5. Review and adapt stack-specific rules if needed

See `init-project.mdc` Phase 8 for the complete step-by-step logic.

A fresh scaffold uses templates for `docs/PRD.md` and `implementation.md`. Preserve existing project requirements when working in an initialized checkout. The `your-turn.md` document (Phase 7) explains this to the developer.

---

## Directory Structure Reference

```
project/
├── .cursor/
│   ├── rules/              # Cursor rules (.mdc files)
│   │   ├── cursor-skill-install-location.mdc
│   │   ├── transparency-report.mdc
│   │   ├── atomic-commits.mdc
│   │   ├── security-first.mdc
│   │   ├── quality-gate.mdc
│   │   ├── plan-execute-verify.mdc
│   │   └── [stack-specific].mdc
│   └── skills/             # Cursor skills (CORRECT location)
│       └── [skill-name]/
│           └── SKILL.md
├── .claude/
│   ├── skills/             # Claude Code skills
│   │   └── [skill-name]/
│   │       └── SKILL.md
│   └── agents/             # Claude Code agents
│       ├── architect.md
│       ├── security.md
│       └── code-reviewer.md
├── .context/
│   └── architecture.md     # Living architecture doc
├── .agents/
│   └── skills/             # TEMP install location (npx skills add)
│                           # Always move to .cursor/skills/ or .claude/skills/
├── docs/
│   ├── PRD.md              # Product requirements
│   ├── TRD.md              # Technical requirements
│   └── specs/              # Specifications and flow index
├── CLAUDE.md               # This file (Claude Code global rules)
├── your-turn.md            # Local, Git-ignored manual setup steps for the developer
├── .env.local.example
├── .gitignore
└── README.md
```

---

## Reminders

- NEVER install skills and leave them in `.agents/skills/` — always move to the correct tool location
- ALWAYS end tasks with a transparency report
- ALWAYS validate security before marking anything as done
- When in doubt about a skill, search first: `npx skills search <keyword>`
