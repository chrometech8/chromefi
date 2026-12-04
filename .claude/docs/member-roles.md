# Member roles

Three roles on `accounts.User.role`: `admin`, `member` and `technician`. A technician is a member who may also use the ChromeFi Flasher's return-to-stock tool and see COMFAST's stock image (Downloads > Comfast EW-71 Stock); otherwise they see exactly what a member sees, with no admin area. Admins set it on the Members page. Public sign-up always creates a `member`. Admins are created or promoted via `POST /api/members/` or `python manage.py grant_role --email ... --role admin` (that path enforces `@chromedia.com`).

A member can additionally be flagged distributor (`is_distributor`, toggled by an admin on the Members page, `PATCH /api/members/<id>/distributor/`). It is a flag, not a role.

Admin sees the admin area (Members, Images, Machines active/trial, license management including bulk transfer). A member sees their own licenses, transfer offers, machines, downloads and purchase pages. Page gating is in `frontend/src/App.tsx`; every admin endpoint is independently gated by `IsAdmin` on the backend, so the frontend gate is convenience only.

Impersonation: an admin can "Login as user" on a member that is active, not an admin, and not themselves (`POST /api/members/<id>/impersonate/`). The admin's id is kept in the session under `impersonator_id`. The session endpoint returns `impersonatedBy`, which drives the banner, and `POST /api/auth/stop-impersonating/` restores the admin. While impersonating, the session has the member's permissions only. Start and end are both written to the activity log with the admin as actor.
