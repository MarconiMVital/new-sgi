# {{PROJECT_NAME}} — Implementation Plan

> Generated from PRD.md
> Last updated: {{DATE}}
> Current Stage: **Stage 0 — Not Started**

---

## ⚠ THIS IS A TEMPLATE — REGENERATE FROM YOUR PRD

This implementation plan contains **generic stages with placeholder tasks**. It must be regenerated once your `PRD.md` is filled with real project data.

**What you need to do:**

1. First, complete your `PRD.md` with real features, business rules, data model, and requirements.
2. Then say: **"Regenerate implementation.md from the PRD"**
3. The AI will rewrite this entire file with:
   - Project-specific tasks derived from your actual features (F01, F02, etc.)
   - Correct database/auth/API tasks matching your chosen stack
   - Stage 4 (Feature Completion) populated with your real Must/Should features
   - Exit criteria tied to your actual NFRs and business rules
4. After regeneration, the AI will also update `AGENTS.md` (business rules, data model sections) and `architecture-decisions.md` to match.

**Do NOT manually edit stages below until the PRD is finalized and this file is regenerated.**

---

## How This Works

This document tracks the full implementation lifecycle. Each stage has:
- **Goal**: What we're trying to achieve
- **Tasks**: Specific deliverables with checkboxes
- **Exit Criteria**: What must be true before moving to the next stage
- **Architecture Decisions**: Decisions made during this stage (logged in `architecture-decisions.md`)

**Rules:**
- Complete all tasks in a stage before moving to the next
- Every task must pass the Quality Gate (lint, types, tests)
- Update "Current Stage" in `AGENTS.md` when transitioning
- Log any architecture decisions in `architecture-decisions.md`

---

## Stage 0: Foundation

**Goal:** Project scaffolding, tooling, and infrastructure ready.

### Prerequisites (developer manual steps)
- [ ] Complete all items in `your-turn.md` (database projects, auth provider, env vars, hosting, GitHub linking)
- [ ] `.env.local` filled with real values (copied from `.env.local.example`)

### Tasks
- [ ] Initialize project with chosen framework
- [ ] Configure TypeScript (strict mode)
- [ ] Configure linting (ESLint/Biome) and formatting (Prettier/Biome)
- [ ] Configure test infrastructure (Vitest/Jest + Playwright/Cypress)
- [ ] Set up database with initial schema (using credentials from `.env.local`)
- [ ] Verify environment variables are correctly loaded
- [ ] Set up CI/CD pipeline (GitHub Actions)
- [ ] Configure git hooks (Husky + lint-staged)
- [ ] Create initial migration files
- [ ] Verify deployment pipeline works (deploy empty app)

### Exit Criteria
- [ ] All `your-turn.md` items completed
- [ ] `npm run dev` starts without errors
- [ ] `npm run lint` passes with zero errors
- [ ] `npm run test` runs (even if no tests yet)
- [ ] `npx tsc --noEmit` passes
- [ ] CI pipeline runs on push to main
- [ ] Deployed to staging environment

---

## Stage 1: Authentication & Authorization

**Goal:** Users can sign up, log in, and access is properly controlled.

### Tasks
- [ ] Implement auth provider integration (Supabase Auth / Clerk / NextAuth)
- [ ] Create login page
- [ ] Create signup page
- [ ] Create password reset flow
- [ ] Implement session management (middleware)
- [ ] Create auth context/provider for client components
- [ ] Set up RLS policies for user-scoped data
- [ ] Implement role-based access control (if applicable)
- [ ] Write auth integration tests
- [ ] Create protected route middleware

### Exit Criteria
- [ ] User can sign up with email/password
- [ ] User can log in and see authenticated content
- [ ] Unauthenticated users are redirected to login
- [ ] RLS policies prevent cross-user data access
- [ ] All auth endpoints have tests

---

## Stage 2: Core Data Model & API

**Goal:** Database schema complete, CRUD operations working.

### Tasks
- [ ] Create all database tables per PRD data model
- [ ] Write RLS policies for all tables
- [ ] Create API routes for CRUD operations
- [ ] Implement input validation (Zod schemas)
- [ ] Create TypeScript types for all entities
- [ ] Write Supabase client utilities (server + client)
- [ ] Seed database with development data
- [ ] Write unit tests for API routes
- [ ] Write integration tests for data operations
- [ ] Document API endpoints in PRD

### Exit Criteria
- [ ] All tables created with proper indexes and constraints
- [ ] RLS policies verified for all tables (test cross-tenant isolation)
- [ ] All CRUD operations tested and working
- [ ] Zod schemas validate all inputs
- [ ] Type safety end-to-end (DB → API → Frontend)

---

## Stage 3: Core UI

**Goal:** Main application screens built and connected to data.

### Tasks
- [ ] Create layout components (header, sidebar, footer)
- [ ] Build dashboard / home page
- [ ] Build entity list views
- [ ] Build entity detail views
- [ ] Build create/edit forms
- [ ] Connect all UI to real API data
- [ ] Implement loading states and error boundaries
- [ ] Add toast notifications for user feedback
- [ ] Responsive design pass
- [ ] Write component tests

### Exit Criteria
- [ ] All core screens from PRD are implemented
- [ ] Data flows end-to-end (UI → API → DB → UI)
- [ ] Loading and error states handled gracefully
- [ ] No TypeScript errors
- [ ] Core user flows tested with Playwright

---

## Stage 4: Feature Completion

**Goal:** All Must-have features from PRD implemented.

### Tasks
<!--
  Fill in based on PRD features. Example:
  - [ ] F01: Implement real-time chat
  - [ ] F02: Implement file upload/download
  - [ ] F03: Implement notifications
  - [ ] F04: Implement search
-->

### Exit Criteria
- [ ] All "Must" features from PRD working
- [ ] All "Should" features from PRD working (or deferred with justification)
- [ ] End-to-end tests cover all critical user flows
- [ ] Performance meets NFR targets

---

## Stage 5: Polish & Hardening

**Goal:** Production-ready quality.

### Tasks
- [ ] Security audit (check all items in AGENTS.md Security-First section)
- [ ] Performance optimization (bundle size, lazy loading, caching)
- [ ] Error monitoring setup (Sentry or equivalent)
- [ ] Logging and observability setup
- [ ] Rate limiting on API routes
- [ ] Input sanitization review
- [ ] Accessibility pass (WCAG 2.1 AA)
- [ ] SEO optimization (if applicable)
- [ ] Documentation review (README, API docs)
- [ ] Load testing (if applicable)

### Exit Criteria
- [ ] No known security vulnerabilities
- [ ] Lighthouse score > 90 (Performance, Accessibility, Best Practices)
- [ ] Error monitoring active and alerting
- [ ] All "Critical" and "High" bugs fixed
- [ ] Documentation complete and accurate

---

## Stage 6: Launch

**Goal:** Live in production.

### Tasks
- [ ] Final QA pass on staging
- [ ] Production environment configured
- [ ] DNS and SSL configured
- [ ] Database migrations applied to production
- [ ] Monitoring dashboards set up
- [ ] Backup strategy verified
- [ ] Rollback plan documented
- [ ] Deploy to production
- [ ] Smoke tests on production
- [ ] Announce launch

### Exit Criteria
- [ ] App accessible at production URL
- [ ] All smoke tests pass
- [ ] Monitoring shows healthy metrics
- [ ] Team knows the rollback procedure

---

## Architecture Decision Log

Decisions are logged in `architecture-decisions.md`. Reference format:

```
### ADR-001: Choose Supabase over Firebase
**Date:** 2025-01-15
**Status:** Accepted
**Context:** Need real-time DB with RLS and PostgreSQL compatibility.
**Decision:** Use Supabase with PostgreSQL + RLS.
**Consequences:** Stronger SQL support, native RLS, but smaller ecosystem than Firebase.
```
