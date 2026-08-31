# Architecture Decisions

> This file logs all significant architecture decisions made during the project.
> Each decision follows the ADR (Architecture Decision Record) format.
> New decisions are appended at the bottom.

---

<!--
  Template for new decisions:

  ### ADR-XXX: [Short title]
  **Date:** YYYY-MM-DD
  **Status:** Proposed | Accepted | Deprecated | Superseded by ADR-XXX
  **Context:** What is the issue we're facing?
  **Decision:** What did we decide?
  **Consequences:** What are the trade-offs?
-->

### ADR-001: Use lowcode-starter as project foundation
**Date:** {{DATE}}
**Status:** Accepted
**Context:** Need a standardized way to bootstrap new projects with AI-assisted development best practices.
**Decision:** Use the lowcode-starter kit with pre-configured rules, skills, and agents for Cursor and Claude Code.
**Consequences:** Consistent developer experience across projects. Rules enforce quality gate, security, and transparency from day one.
