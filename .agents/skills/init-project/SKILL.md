---
name: init-project
description: Run the new-sgi project setup wizard in Codex when the user explicitly asks to initialize the project or run init-project.mdc. Do not use for routine coding, repository inspection, or changes to the wizard itself.
---

# Initialize the project in Codex

1. Locate the Git repository root. Read its `AGENTS.md` and `init-project.mdc` in full. The root `init-project.mdc` is the canonical workflow for every supported tool.
2. Start with one discovery question at a time, preserving work already present. Treat Codex as the current tool, and ask whether the generated project should also support Cursor or Claude Code.
3. Do not install dependencies, generate files, or change Git during discovery. Summarize the intended setup and wait for confirmation before proceeding.
4. Follow the selected-tool paths and verification steps in the wizard. If a required capability is unavailable, document the blocked step instead of claiming success.

To run the same wizard without the skill selector, ask Codex: `Run init-project.mdc in Codex.`
