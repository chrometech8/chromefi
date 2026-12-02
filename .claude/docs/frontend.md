# Frontend (`frontend/`)

Vite + React 19 + TypeScript 7. Styling is Tailwind 4 utility classes, no CSS-in-JS, no CSS Modules.

## Commands

```sh
npm run dev            # http://localhost:3100, API at VITE_API_BASE_URL
npm run build          # tsc -b && vite build
npm run build:staging
npm run lint           # oxlint + design-system boundary + inline-style checks
npm run test           # vitest
```

Needs `frontend/.env.development` (copy from `.env.example`). `npm run lint` and `npm run build` both type-check and both run in CI; run both clean before committing frontend changes.

## Conventions

Styling is Tailwind classes via `className` only. No inline `style` props and no stray `.css` file beyond `index.css`. Enforced by `scripts/check-no-inline-style.mjs`.

Reusable UI is the design system, imported only through `@ds`: components in `src/components/`, tokens and the barrel in `src/design-system/`. The two directories are one module and must not import app code; enforced by `scripts/check-ds-boundary.mjs`, oxlint `no-restricted-imports`, and `tsconfig.ds.json`. Use theme tokens (`text-text-heading`, `bg-warning-bg`, `border-border`, ...) instead of raw colors.

A component's variant/size/tone prop is a closed union from an exported `as const` tuple, with its class map typed `satisfies Record<Variant, string>`.

All API calls go through `src/api.ts` (`apiGet` / `apiPost` / `apiPatch` / `apiDelete`), which handles credentials and the CSRF header; paths are relative to `/api`. Session state comes from `useAuthSession` (includes `impersonatedBy`). Routing is the in-house `useViewRoute` / `useAuthRoute`, with per-role page gating in `App.tsx` (`ADMIN_ONLY_VIEWS`, `MEMBER_ONLY_VIEWS`).

## Best practices

Hooks never run conditionally (oxlint `react/rules-of-hooks` is an error). Derive state during render instead of mirroring it with `useEffect`. Avoid `any`. Every interactive element gets an accessible name.
