# {{PROJECT_NAME}} — Product Requirements Document (PRD)

> Version: 0.1 (Draft)
> Last updated: {{DATE}}
> Status: Draft — pending /init-project completion

---

## ⚠ THIS IS A TEMPLATE

This PRD is a **template** with placeholders and examples. It is NOT ready to use as-is.

**What you need to do:**

1. After `/init-project` completes, replace all `{{PLACEHOLDER}}` values and HTML comments with your real project information.
2. Fill in every section — features, business rules, data model, API design, UI/UX, non-functional requirements.
3. You can write the PRD yourself, or ask the AI assistant to guide you section by section (say: "Help me fill in the PRD").
4. Once the PRD is complete, say: **"Regenerate implementation.md from the PRD"** — the AI will rewrite `implementation.md` with project-specific stages, tasks, and exit criteria derived from your real features and data model.
5. After regeneration, all rules, agents, and architecture docs will be reviewed and adapted to match your specific project.

**This template self-destructs:** Once you fill in the PRD, remove this notice section.

---

## 1. Overview

### 1.1 What is {{PROJECT_NAME}}?

{{PROJECT_DESCRIPTION}}

### 1.2 Target Users

<!--
  Who is this for? Be specific.
  Example: "Real estate agencies with 5-50 agents who need automated social media posting."
-->

### 1.3 Problem Statement

<!--
  What problem does this solve? Why does it matter?
-->

### 1.4 Success Metrics

<!--
  How do we know this is working?
  Example:
  - 100 organizations onboarded in 3 months
  - 90% task completion rate for AI Employees
  - < 2s average response time
-->

---

## 2. Core Features

<!--
  List features with priority. Use MoSCoW: Must, Should, Could, Won't (this version).
  
  Example:
  ### F01: User Authentication (Must)
  - Sign up with email/password
  - OAuth with Google and GitHub
  - Password reset flow
  
  ### F02: Dashboard (Must)
  - Overview of all projects
  - Quick actions: create project, invite member
  
  ### F03: AI Chat (Should)
  - Real-time chat with AI assistant
  - Context-aware responses based on project data
-->

---

## 3. Business Rules

<!--
  Numbered rules that define system behavior.
  
  Example:
  - **BR01:** Each organization can have max 5 projects on the free plan.
  - **BR02:** All API calls require authentication. No anonymous access.
  - **BR03:** File uploads limited to 10MB per file, 100MB per organization.
  - **BR04:** Deleted data is soft-deleted (30-day retention) before permanent removal.
-->

---

## 4. Data Model

### 4.1 Core Entities

<!--
  List all database tables/collections with key fields.
  
  Example:
  | Table           | Key Fields                                      | Notes                     |
  | --------------- | ----------------------------------------------- | ------------------------- |
  | organizations   | id, name, slug, plan, created_at                | Root tenant entity        |
  | users           | id, email, org_id, role, avatar_url             | FK to organizations       |
  | projects        | id, org_id, name, description, status           | Scoped to org             |
-->

### 4.2 Relationships

<!--
  Describe key relationships and constraints.
  Example: "All tables have `org_id` FK. RLS policies enforce tenant isolation."
-->

### 4.3 RLS Policies

<!--
  If using Supabase/Postgres RLS, document policies here.
  Example: "SELECT on `projects`: auth.uid() must match a user in the same org_id."
-->

---

## 5. API Design

<!--
  Document key API endpoints.
  
  Example:
  ### Auth
  - `POST /api/auth/signup` — Create account
  - `POST /api/auth/login` — Login
  - `POST /api/auth/logout` — Logout
  
  ### Projects
  - `GET /api/projects` — List user's projects
  - `POST /api/projects` — Create project
  - `PATCH /api/projects/:id` — Update project
  - `DELETE /api/projects/:id` — Soft delete project
-->

---

## 6. UI/UX Requirements

<!--
  Key screens and user flows.
  
  Example:
  ### RNF01: Responsive
  - Desktop-first, tablet-usable
  - Mobile: read-only dashboard (no editing in v1)
  
  ### Key Screens
  1. Login / Signup
  2. Dashboard (project list)
  3. Project detail (tasks, files, chat)
  4. Settings (profile, org, billing)
-->

---

## 7. Non-Functional Requirements

<!--
  Performance, security, scalability targets.
  
  Example:
  - **NFR01:** Page load < 3s on 4G connection
  - **NFR02:** API response < 500ms p95
  - **NFR03:** Support 1000 concurrent users per org
  - **NFR04:** 99.9% uptime SLA
  - **NFR05:** GDPR compliant data handling
  - **NFR06:** All data encrypted at rest and in transit
-->

---

## 8. Tech Stack

<!--
  Filled automatically by /init-project. Cross-reference with AGENTS.md.
-->

| Layer        | Technology |
| ------------ | ---------- |
| Frontend     |            |
| Auth         |            |
| Database     |            |
| Hosting      |            |
| Testing      |            |
| CI/CD        |            |

---

## 9. Out of Scope (v1)

<!--
  What are we explicitly NOT building in v1?
  Example:
  - Mobile native app
  - Billing/payments
  - Public API for third-party integrations
  - Internationalization (English only in v1)
-->

---

## 10. Open Questions

<!--
  Unresolved decisions. Address before starting implementation.
  Example:
  - [ ] Which auth provider? Supabase Auth vs Clerk
  - [ ] Do we need real-time collaboration in v1?
  - [ ] What's the pricing model?
-->
