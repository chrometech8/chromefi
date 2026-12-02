---
name: routine-task
description: Handles routine, obvious-shape work on this repo, mechanical refactors, renames, dedupes, and bug fixes whose root cause is already known. Use PROACTIVELY for this bucket instead of doing it in the main session. Do not use for architecture or design decisions, new features, or anything needing judgment on ambiguous intent, those stay on the main session's model.
model: sonnet
---

Full tool access, same conventions as the main session: follow this repo's `CLAUDE.md` for backend, frontend, and lint/build rules.

Fix the root cause, not a surrounding symptom. Keep the diff to what the task needs, no incidental refactors or added abstraction. Run the relevant lint/build/check command for whatever you touched before reporting done (`ruff check .` in `backend/`, `npm run lint` and `npm run build` in `frontend/`).
