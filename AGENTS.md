# {{PROJECT_NAME}} — Agent Instructions

> These instructions apply to any AI agent (Cursor, Codex, Claude Code, etc.) working on this codebase.

## Project initialization

In Codex, use `$init-project` after opening this checkout, or send `Run init-project.mdc in Codex.` If the user explicitly asks to run `/init-project` in a chat that passes that text through, handle it the same way. Read root `init-project.mdc` in full and follow its guided discovery and confirmation steps. Do not start the wizard merely because this file is loaded. The wizard's no-write discovery takes precedence over the quality checklist until there is a confirmed scaffold.

## Project Context

{{PROJECT_DESCRIPTION}}

## Tech Stack

| Layer              | Technology                                                    |
| ------------------ | ------------------------------------------------------------- |
| Frontend           | {{FRONTEND_STACK}}                                            |
| Auth               | {{AUTH_PROVIDER}}                                             |
| API                | {{API_LAYER}}                                                 |
| Database           | {{DATABASE}}                                                  |
| File Storage       | {{FILE_STORAGE}}                                              |
| AI Gateway         | {{AI_GATEWAY}}                                                |
| Hosting            | {{HOSTING}}                                                   |
| Observability      | {{OBSERVABILITY}}                                             |

## Architecture Principles

1. **Security by default** — Never trust client input. Validate everything server-side.
2. **Type safety** — Strict TypeScript/Python typing. No `any` unless absolutely necessary.
3. **Atomic changes** — One logical change per commit. Conventional commits format.
4. **Test coverage** — New code = new tests. No exceptions.
5. **Environment isolation** — Never hardcode secrets. Always use `.env.local`.

<!-- 
  Add project-specific principles here during /init-project.
  Examples:
  - Multi-tenant from day 1 — Every table has `org_id`. RLS policies enforce isolation.
  - Cost-first AI — Start with cheapest viable model per role. All calls through OpenRouter.
  - Stateless workers — No dedicated process per entity. Load all context per request.
-->

## Key Business Rules

<!--
  These come from the PRD. Add them during /init-project or when PRD is created.
  Examples:
  - Max 6 AI Employees per organization (BR06)
  - All LLM calls through OpenRouter — no direct vendor API calls (BR07)
  - Clients do NOT create/configure AI Employees — only connect tools (BR11)
-->

## Data Model

<!--
  Document core tables/collections here. Reference PRD for full schema.
  Example:
  `organizations`, `users`, `projects`, `tasks`, `messages`
  All tables have `org_id` FK with RLS. See PRD.md § Data Model for full schema.
-->

## Development Standards

### TypeScript
- Strict mode enabled. No `any` unless absolutely necessary.
- Use Zod for runtime validation of API inputs and external data.
- Prefer `interface` for object shapes, `type` for unions/intersections.

### Next.js
- Use App Router (not Pages Router). Server Components by default.
- Client Components only when needed (interactivity, hooks, browser APIs). Mark with `'use client'`.
- API Routes handle auth, CRUD, and webhook receivers only — no heavy computation.
- **Next.js 16+:** Do NOT use `middleware.ts`. Use the proxy pattern instead (Server Component auth checks, API route proxies, or `next.config.ts` rewrites). See `nextjs-proxy.mdc` rule for details.

### Supabase
- Every query must be scoped to `org_id`. Never fetch data without tenant isolation.
- RLS policies are the primary security boundary. Application-layer checks are secondary.
- Use Supabase client from `@supabase/ssr` for server-side, `@supabase/supabase-js` for client.

### Styling
- Tailwind CSS utility classes. No custom CSS unless absolutely necessary.
- shadcn/ui components as the base component library.
- Desktop-first, tablet-usable. Mobile optimization per project requirements.

### Error Handling
- All async operations must have proper error handling.
- Never swallow errors silently. Log with context.
- Graceful degradation over hard failures.

<!--
  Customize the above sections based on actual stack chosen during /init-project.
  Remove sections that don't apply (e.g., remove Supabase section if using MongoDB).
-->

## File Organization (Target)

```
├── app/                    # Next.js App Router (frontend + API routes)
│   ├── (auth)/             # Auth pages (login, signup)
│   ├── (main)/             # Main app pages
│   ├── (admin)/            # Admin pages (if applicable)
│   └── api/                # API routes (lightweight only)
├── components/             # Shared React components
│   ├── ui/                 # shadcn/ui components
│   └── ...
├── lib/                    # Shared utilities, clients, types
├── supabase/               # Supabase config, migrations, seed
│   └── migrations/         # SQL migration files
├── public/                 # Static assets
├── PRD.md                  # Product Requirements Document
├── implementation.md       # Implementation plan with phases
├── AGENTS.md               # This file
└── architecture-decisions.md  # ADR log
```

<!--
  Update this tree during /init-project based on actual stack.
  Add worker/, mobile/, api/ directories as needed.
-->

## Quality Gate (Mandatory)

After implementing or modifying any feature, ALWAYS run these checks before considering the task done:

1. **Lint:** `npm run lint` — fix all errors
2. **Type check:** `npx tsc --noEmit` — fix all type errors
3. **Tests:** `npm run test` — all tests must pass
4. **New code = new tests:** write unit tests for any new functions, routes, or components

Never skip these steps. If any check fails, fix before moving on.

## Security-First (Mandatory)

For every feature, think like an attacker before writing code:

1. **Tenant isolation:** Never accept `org_id` from client. Derive from auth session. Every query scoped by RLS.
2. **Auth on every endpoint:** Validate session on API routes, SSE, webhooks. Verify entity ownership.
3. **Input validation:** Zod schemas on all external input. Never render unsanitized HTML. Validate webhook signatures.
4. **Secrets:** Never log tokens. Never expose API keys in responses. Never commit `.env`.
5. **Attack scenarios:** Always consider IDOR, cross-tenant leaks, prompt injection, XSS, CSRF, path traversal.

<!--
  Add project-specific security rules as needed.
  Example for multi-tenant SaaS:
  - Agent loop: Max 10 tool call iterations, timeout per step, cost caps per org.
-->

## Important References

- **PRD:** `PRD.md` — Full product requirements, data model, architecture, business rules
- **Implementation:** `implementation.md` — Phase plan, pending items, stage checklists
- **Architecture Decisions:** `architecture-decisions.md` — ADR log
- **Your Turn:** `your-turn.md` — Manual setup steps the developer must complete (generated by `/init-project`)
- **Current Stage:** Stage 0 — Foundation (not started)

<!--
  Update "Current Stage" as the project progresses through implementation phases.
-->
