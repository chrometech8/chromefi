import { cx } from '../design-system/cx.ts'

export type SpinnerProps = {
  fullPage?: boolean
}

export function Spinner({ fullPage = false }: SpinnerProps) {
  return (
    <span role="status" className={cx(fullPage ? 'flex w-full justify-center py-8' : 'inline-flex')}>
      <svg className="size-8 animate-spin text-accent" fill="none" viewBox="0 0 24 24" aria-hidden>
        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
      </svg>
      <span className="sr-only">Loading…</span>
    </span>
  )
}
