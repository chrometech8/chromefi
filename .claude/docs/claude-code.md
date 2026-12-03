# Claude Code

`.claude/settings.json` sets `"model": "opus"`, the default for every contributor's session on this repo, and denies the irreversible commands (`manage.py flush`, `migrate <app> zero`, `docker compose down -v`, force-push, `git reset --hard`).

Match the rigor to the decision, not every task to the same process. A design or architecture choice with no existing precedent in this codebase (a new Django app, a new cross-cutting pattern, a new auth flow) doesn't get implemented on the first idea: work out at least two genuinely different approaches and compare them before committing to one. Routine implementation, bug fixes, and anything with an obvious shape don't need that, one careful pass is enough.

**Model routing.** Architecture and design decisions, new features, and anything needing judgment on ambiguous intent stay on this session's own model (opus). Once a task is confirmed routine, a mechanical refactor, a rename, a dedupe, or a bug fix whose root cause is already known, delegate it to the `routine-task` subagent (`.claude/agents/routine-task.md`, pinned to sonnet) via the Agent tool. Don't delegate anything that needs a second architectural opinion, a review, or judgment on an ambiguous requirement.

**Verify before reporting done.** Lint passing is not verification. For a backend change, exercise the actual endpoint (Django test client or `curl` against `runserver`) and check the response and side effects. For a frontend change, run `npm run lint` and `npm run build`, and for anything visual, look at it in the browser.

**Skills** (`.claude/skills/`): `run-local` starts the stack and opens the app, `verify-backend` checks endpoints through a throwaway SQLite harness, `pre-push` reproduces CI locally. Use them instead of rediscovering those steps.

**Git.** Commit straight to `main`, never a feature branch or PR; if the checkout is on another branch, ask before moving the work to `main` (README "Pushing changes"). The user pulls and pushes; don't push from the session. Never run a destructive git command (`reset --hard`, `checkout -- .`, `clean -fd`, force-push) unless explicitly asked. Never put a secret value (tokens, passwords, shared secrets) in a commit message, a doc, or any output sent to an external service.

`.claude/settings.local.json` is personal and gitignored. A contributor's own personal tooling or preferences don't belong in this directory.
