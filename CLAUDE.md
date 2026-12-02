# chromefi-manager

Licensing console for the ChromeFi PisoWifi fleet. Django 6 + DRF backend (`backend/`), Vite + React 19 + TypeScript frontend (`frontend/`), Playwright end-to-end tests (`e2e/`), staging deploy scripts (`ops/deploy/`). Email/password auth with Admin/Member roles (a member can also be flagged distributor); admins can "Login as user" to impersonate a member. Router firmware, ESP32 coinslot firmware and the Flasher desktop app live in the separate `chromefi-firmware` repo, which publishes builds into this app via `/api/downloads/ingest/`.

Full setup: see `README.md`. Each file below is self-contained, update the one that owns a rule instead of adding a new one here.

@.claude/docs/backend.md
@.claude/docs/frontend.md
@.claude/docs/ci-deploy.md
@.claude/docs/member-roles.md
@.claude/docs/claude-code.md
