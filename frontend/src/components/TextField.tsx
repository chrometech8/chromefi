import { useId, type ReactNode } from 'react'
import { cx } from '../design-system/cx.ts'

export const TEXT_FIELD_KINDS = ['text', 'email', 'password'] as const

export type TextFieldKind = (typeof TEXT_FIELD_KINDS)[number]

export type TextFieldProps = {
  label: string
  value: string
  onChange: (value: string) => void
  error?: string
  hint?: string
  disabled?: boolean
  kind?: TextFieldKind
  autoComplete?: string
  /** Rendered to the right of the label in the same row, e.g. a "Forgot password?" link. */
  labelExtra?: ReactNode
}

export function TextField({
  label,
  value,
  onChange,
  error,
  hint,
  disabled = false,
  kind = 'text',
  autoComplete,
  labelExtra,
}: TextFieldProps) {
  const id = useId()
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const describedBy = [hint && hintId, error && errorId].filter(Boolean).join(' ') || undefined

  return (
    <div className="flex flex-col gap-1 text-left font-sans">
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="text-sm font-medium text-text-heading">
          {label}
        </label>
        {labelExtra}
      </div>
      <input
        id={id}
        type={kind}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        autoComplete={autoComplete}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={cx(
          'rounded-md border bg-bg px-3 py-2 text-md text-text-heading outline-none',
          'focus:border-accent disabled:cursor-not-allowed disabled:opacity-50',
          error ? 'border-danger' : 'border-border',
        )}
      />
      {hint && (
        <span id={hintId} className="text-sm text-text">
          {hint}
        </span>
      )}
      {error && (
        <span id={errorId} className="text-sm text-danger">
          {error}
        </span>
      )}
    </div>
  )
}
