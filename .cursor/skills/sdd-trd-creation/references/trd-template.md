# Canonical TRD template

## TRD Structure

Generate all 17 sections below in order. Do not omit any section — mark it `N/A — not applicable to this product` only if truly irrelevant (e.g., § 12 File Handling for a product with no file uploads).

---

### § 1 — Executive Technical Summary

→ Cross-reference: Business PRD § 1 — Executive Summary

Write 2–3 paragraphs covering:
- What is being built at a **system level** (not business level)
- The architectural approach chosen and why (from PRD tech decisions if present)
- Key constraints (compliance, integrations, scalability targets)
Then output this table, populated from PRD data:

| Field | Value |
|---|---|
| Product Name | [from PRD] |
| Primary Platform | [from PRD] |
| System Architecture | [Monolith / Microservices / Serverless / Hybrid] |
| Primary Language(s) | [from PRD] |
| Database Engine | [from PRD] |
| Auth Provider | [from PRD] |
| Hosting / Cloud | [from PRD] |
| Compliance Scope | [from PRD] |
| Target Uptime (Beta) | [from PRD or TBD] |
| TRD Version | 0.1 — [generation date] |

---

### § 2 — System Architecture Overview

→ Cross-reference: Business PRD § 2 — About the Business

Cover:
- **Architecture Pattern**: State the pattern (Monolith / Microservices / Serverless / Hybrid) and its rationale in 1–2 sentences
- **Component Diagram Description**: Describe all major system components and how they communicate. Note that the actual diagram will be linked from the Architecture Diagram tool.
- **Data Flow Summary**: How data moves from the user's device through the system and back — describe as a numbered sequence
Then output the Environment Strategy table:

| Environment | Purpose | Infra | Auto-Deploy? |
|---|---|---|---|
| Development | Local dev + unit tests | [e.g., Docker Compose] | N/A |
| Staging | QA + client review | [TBD — pending engineering input] | Yes (on PR merge) |
| Production | Live user traffic | [TBD — pending engineering input] | No (manual approval) |

---

### § 3 — Tech Stack & Infrastructure

→ Cross-reference: Business PRD § 3 — Discovery Process & Methodology

Output a complete, version-pinned technology table. Derive values from PRD tech decisions; use `[TBD — pending engineering input]` for any missing entry:

| Layer | Technology | Version | Rationale |
|---|---|---|---|
| Frontend | [from PRD] | [version] | [from PRD or TBD] |
| State Management | [from PRD] | [version] | [TBD] |
| Backend | [from PRD] | [version] | [from PRD or TBD] |
| API Style | [REST / GraphQL] | — | [TBD] |
| Primary DB | [from PRD] | [version] | [TBD] |
| Cache | [from PRD or TBD] | [version] | [TBD] |
| Queue | [from PRD or TBD] | [version] | [TBD] |
| Search | [from PRD or TBD] | [version] | [TBD] |
| File Storage | [from PRD or TBD] | — | [TBD] |
| Auth | [from PRD] | — | [TBD] |
| Email | [from PRD or TBD] | — | [TBD] |
| CI/CD | [TBD] | — | [TBD] |
| Monitoring | [TBD] | — | [TBD] |
| Error Tracking | [TBD] | — | [TBD] |

Then describe the **Infrastructure Topology** covering:
- Cloud provider and region(s)
- Container orchestration approach (if any)
- CDN strategy
- DNS / load balancer approach
- Backup and disaster recovery approach
---

### § 4 — Data Architecture & Models

→ Cross-reference: Business PRD § 6 — Feature Overview

For each core entity identified in the PRD feature list:

1. State the **Entity Name** and a one-sentence description
2. Output a **Key Fields Table**:
| Field Name | Type | Constraints | Notes |
|---|---|---|---|
| id | UUID | Primary Key, Not Null | Auto-generated |
| created_at | TIMESTAMP | Not Null | UTC |
| updated_at | TIMESTAMP | Not Null | UTC, auto-updated |
| [field] | [type] | [constraints] | [notes] |

3. After all entities, output the **Entity Relationship Summary Table**:
| Entity A | Relationship | Entity B | Notes |
|---|---|---|---|
| [Entity] | has many / belongs to / many-to-many | [Entity] | [e.g., Soft-delete cascade] |

4. Output the **Data Retention & Deletion Policy Table**:
| Data Type | Retention Period | Deletion Method | Compliance Trigger |
|---|---|---|---|
| User PII | Account lifetime | Hard delete on request | GDPR right-to-erasure |
| Audit Logs | 12 months | Archive → purge | SOC 2 |
| [other] | [TBD] | [TBD] | [TBD] |

---

### § 5 — API Design & Contracts

→ Cross-reference: Business PRD § 6 — Feature Overview

Open with a 1–2 sentence description of the API design philosophy (REST / GraphQL / gRPC) and versioning strategy (e.g., URL path versioning `/api/v1/`).

For each major resource group, output an **Endpoint Summary Table**:

| Method | Endpoint | Auth Required | Description | Rate Limit |
|---|---|---|---|---|
| POST | /api/v1/auth/login | No | Authenticate user | 10/min per IP |
| GET | /api/v1/users/:id | Yes (JWT) | Fetch user profile | 100/min |
| [derive from PRD features] | | | | |

Then output:

**Standard Response Envelope** — describe the standard JSON shape for success and error responses as a code block.

**Error Code Registry Table**:

| HTTP Status | Code | Message | When Used |
|---|---|---|---|
| 400 | INVALID_INPUT | Validation failed | Malformed request body |
| 401 | UNAUTHORIZED | Unauthorized action | Missing / invalid JWT |
| 403 | FORBIDDEN | Insufficient permissions | Role mismatch |
| 404 | NOT_FOUND | Resource not found | Missing entity |
| 429 | RATE_LIMITED | Too many requests | Rate limit exceeded |
| 500 | SERVER_ERROR | Internal server error | Uncaught exception |

**Webhook Events Table** (if the PRD includes webhooks or payment integrations):

| Event Name | Trigger | Payload Summary |
|---|---|---|
| [event] | [trigger condition] | { [fields] } |

---

### § 6 — Roles & Permission Matrix

→ Cross-reference: Business PRD § 5 — User Personas & Stories / § 8 — Monetization Strategy

List roles derived from the PRD (personas + tier definitions):

- **[Role Name]**: [One-sentence description]
Then output the Permission Matrix table. Derive rows from PRD features; derive columns from roles:

| Permission | [Role 1] | [Role 2] | [Role N] |
|---|---|---|---|
| [Permission Name] | Yes / No / [condition] | Yes / No / [condition] | Yes / No / [condition] |

---

### § 7 — Authentication & Authorization

→ Cross-reference: Business PRD § 3 — Discovery Process (Key Decisions)

Describe the full auth model:

- **Auth Flow Description**: Step-by-step numbered list for each flow (Login, Token Refresh, Logout)
- **Token Strategy Table**:
| Token Type | Storage Location | Expiry | Rotation Policy |
|---|---|---|---|
| Access Token | Memory (JS) | 15 minutes | On every refresh |
| Refresh Token | HTTP-only cookie | 7 days | Rotated on use |
| API Key | Hashed in DB | Never (manual revoke) | Revocable by user |

Then provide a dedicated subsection for each auth flow found in the PRD:
- **Sign In**
- **Sign Up**
- **Logout**
- **Reset Password**
- Any additional flows (SSO, MFA) — if out of beta scope, mark `[Out of Scope — deferred to V1/V2]`
---

### § 8 — Feature Technical Specifications

→ Cross-reference: Business PRD § 6 — Feature Overview

For **each feature** listed in the PRD Feature Overview table, create a subsection:

#### [Feature Name]

**Overview**: 2–3 sentences describing what this feature does at a system level.

**Business Rules**: Bullet list of constraints, validations, and edge-case behaviors. Be precise — use exact values, types, and limits extracted from the PRD.

**[Feature-Specific Sub-sections]**: Add sub-sections relevant to the feature (e.g., for file upload: "Upload Flow", "Validation Rules", "Storage Path Convention"; for notifications: "Trigger Conditions", "Delivery Guarantees").

**Acceptance Criteria**:
- [ ] [Criteria 1 — must be measurable, e.g., "List view loads in < 300ms with 1,000 items"]
- [ ] [Criteria 2]
---

### § 9 — Third-Party Integrations

→ Cross-reference: Business PRD § 8 — Monetization Strategy

For each external integration identified in the PRD:

**Integration Overview Table**:

| Integration | Purpose | SDK / API Version | Auth Method | Webhook Support | Fallback if Down |
|---|---|---|---|---|---|
| [from PRD] | [purpose] | [TBD — pending engineering input] | [TBD] | Yes / No | [TBD] |

**Data Shared per Integration Table**:

| Integration | Data Sent | Data Received | PII Involved | Stored Locally? |
|---|---|---|---|---|
| [from PRD] | [fields] | [fields] | Yes (specify) / No | [what is stored] |

---

### § 10 — Performance, Scalability & Reliability

→ Cross-reference: Business PRD § 10 — Risks & Mitigation

**Performance Targets Table**:

| Metric | Beta Target | V1 Target | Measurement Method |
|---|---|---|---|
| API response time (p95) | < 300ms | < 200ms | [TBD — monitoring tool] |
| Page load (LCP) | < 3s on 4G | < 2s on 4G | Lighthouse CI |
| Time to Interactive (TTI) | < 4s | < 3s | Lighthouse CI |
| Concurrent users | [from PRD or TBD] | [from PRD or TBD] | Load test (k6) |
| Uptime SLA | 99.5% | 99.9% | [TBD — uptime monitor] |
| Error rate (5xx) | < 1% | < 0.1% | [TBD — error tracker] |
| DB query time (p95) | < 100ms | < 50ms | Slow query log |

**Scalability Strategy** — describe:
- Horizontal scaling approach
- Database indexing strategy for high-read entities
- Caching strategy (what is cached, TTL values, invalidation triggers)
- Queue-based offloading for heavy async jobs
**Reliability & Disaster Recovery Table**:

| Scenario | RTO | RPO | Recovery Procedure |
|---|---|---|---|
| Single instance failure | < 1 min | 0 | Auto-restart via orchestrator |
| Database failure | < 5 min | < 5 min | Failover replica |
| Full region outage | [Out of Scope — deferred to V1] | — | — |
| Data corruption | < 2 hours | < 24 hours | Point-in-time restore |

---

### § 11 — Notifications & Communication

→ Cross-reference: Business PRD § 6 — Feature Overview (Notifications feature)

If the PRD includes a notifications feature, output:

**Notification Types Table**:

| Notification Type | Trigger Event | Channel(s) | Provider | Template ID |
|---|---|---|---|---|
| Welcome email | User registration | Email | [from PRD] | [TBD] |
| Password reset | Reset requested | Email | [from PRD] | [TBD] |
| [derive from PRD features] | | | | |

**Notification Preference Model**: Describe how users opt in/out and where preferences are stored (DB field, table).

**Notification Menu** (if in-app notifications are in scope): Describe the data model and display mechanism for the in-app notification feed.

If notifications are not in the PRD, mark this section: `N/A — no notification system in beta scope.`

---

### § 12 — File Handling & Media

→ Cross-reference: Business PRD § 6 — Feature Overview

If the product has file upload or media features, output:

| Attribute | Spec |
|---|---|
| Accepted File Types | [from PRD or TBD] |
| Max File Size | [from PRD or TBD] |
| Max Storage per User | [from PRD or TBD] |
| Storage Provider | [from PRD or TBD] |
| Delivery Method | [e.g., Pre-signed URLs, expiry = 1 hour] |
| Virus Scanning | [Yes / No — provider if Yes] |
| Image Processing | [TBD — pending engineering input] |
| Backup Policy | [TBD — pending engineering input] |

If the product has no file upload/media features, mark this section: `N/A — no file handling in scope.`

---

### § 13 — Testing Strategy

→ Cross-reference: Business PRD § 10 — Risks & Mitigation

**Testing Coverage Requirements Table**:

| Test Type | Coverage Target | Tooling | Runs On |
|---|---|---|---|
| Unit Tests | ≥ 80% | [TBD] | Every PR |
| Integration Tests | Critical paths | [TBD] | Every PR |
| E2E Tests | Happy paths | [TBD] | Pre-deploy (staging) |
| Load Tests | Launch traffic | k6 | Pre-production release |
| Security Scan | OWASP Top 10 | [TBD] | Weekly + pre-release |
| Accessibility | WCAG 2.1 AA | axe-core | Every PR (UI changes) |

**Critical Test Scenarios** — list the top 10 scenarios that must have automated coverage before beta launch. Derive from PRD features and user flows:

1. User can register, verify email, and log in
2. [Derive from PRD core feature flows]
3. [Derive from PRD monetization / subscription lifecycle if applicable]
4. [Derive from PRD file upload if applicable]
5. [Derive from PRD role/permission rules]
6–10. `[TBD — pending QA input]`
---

### § 14 — DevOps, CI/CD & Release Strategy

→ Cross-reference: Business PRD § 12 — Deliverables & Documentation

**CI/CD Pipeline Table**:

| Stage | Trigger | Actions | Gate to Next Stage |
|---|---|---|---|
| Lint & Type Check | Every push | ESLint, TypeScript, Prettier | Must pass |
| Unit Tests | Every push | [TBD], coverage report | ≥ 80% coverage |
| Build | Every push | Docker image build + push to registry | Must succeed |
| Integration Tests | PR to main | Spin up test DB, run API tests | Must pass |
| Deploy to Staging | Merge to main | Automated deploy | Auto |
| E2E Tests | Post-staging deploy | [TBD] suite | Must pass |
| Deploy to Prod | Manual approval | Blue/green or rolling deploy | Human sign-off |

- **Feature Flag Strategy**: Describe how new features are gated (e.g., flags stored in DB, env vars, or third-party tool). If not yet decided: `[TBD — pending engineering input]`
- **Rollback Procedure**: Describe how a bad deploy is rolled back — time target and whether automated or manual.
- **Secrets Management**: State how API keys, DB credentials, and tokens are stored and rotated.
---

### § 15 — Technical Risks & Mitigation

→ Cross-reference: Business PRD § 10 — Risks & Mitigation

Derive technical risks from the PRD's risk table and supplement with standard engineering risks. Minimum 8 rows:

| # | Category | Risk Description | Likelihood | Impact | Mitigation Strategy |
|---|---|---|---|---|---|
| 1 | Technical | Third-party API introduces breaking change | Low | High | Pin SDK version; monitor changelog; integration tests |
| 2 | Performance | DB queries degrade at scale without indexing | Medium | High | Index all FK + filter columns; load test before launch |
| 3 | Security | JWT tokens leaked via XSS | Low | Critical | HttpOnly cookies for refresh; CSP headers; sanitize inputs |
| 4 | Scalability | Single-instance bottleneck at concurrent user peak | Medium | Medium | Horizontal scaling from day 1; load test pre-launch |
| 5 | Compliance | GDPR deletion request not fully propagated across services | Medium | High | Deletion cascade + audit trail; legal review |
| 6 | Operational | Missing monitoring causes silent failures in production | Medium | High | Full APM + alerting before beta; on-call runbook |
| 7 | Integration | Webhook delivery failure causes billing state mismatch | Medium | Critical | Idempotent handlers; retry queue; reconciliation job |
| 8 | [Derived from PRD] | [TBD — pending technical discovery] | [TBD] | [TBD] | [TBD] |

---

### § 16 — General Business Rules

→ Cross-reference: Business PRD § 6 — Feature Overview / § 9 — Design Guidelines

List all cross-cutting engineering rules that apply to every feature. Extract from PRD design guidelines and add standard engineering defaults:

- All data-fetching UI states must show skeleton loaders while loading
- All successful DB write operations must display a descriptive success toast notification
- All DB or API errors must display a descriptive error toast notification with the error context
- All pages and components must be fully responsive (mobile-first; breakpoints: 375px / 768px / 1280px)
- All forms must validate client-side before submission and display field-level error messages
- All destructive actions (delete, cancel subscription) must require a confirmation step
- [Add further rules derived from PRD design guidelines and UX principles]
---

### § 17 — Open Technical Questions & Decisions Needed

→ Cross-reference: Business PRD § 11 — Open Questions & Decisions Needed

Group by area. Derive questions from PRD open questions plus standard TRD unknowns:

**Architecture & Infrastructure**

| # | Question | Context / Options | Owner | Due |
|---|---|---|---|---|
| 1 | [e.g., Monolith vs. services split at launch?] | [Options from PRD or TBD] | Tech Lead | [TBD] |

**Data & API**

| # | Question | Context / Options | Owner | Due |
|---|---|---|---|---|
| 1 | [e.g., REST vs GraphQL for client-facing API?] | [TBD] | Backend Lead | [TBD] |

**Security & Compliance**

| # | Question | Context / Options | Owner | Due |
|---|---|---|---|---|
| 1 | [e.g., Is GDPR compliance required for beta?] | [from PRD compliance scope] | Tech Lead + Legal | [TBD] |

**Out-of-Scope Technical Confirmations**

The following are explicitly out of scope for beta and will not be engineered:
- [Derive from PRD § 7 — Beyond Beta roadmap items]
- [Derive from PRD § 11 — Out-of-Scope Confirmations]
- Any item marked `[Out of Scope — deferred to V1/V2]` elsewhere in this TRD
---
