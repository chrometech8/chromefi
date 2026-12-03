import { useId } from 'react'
import { cx } from '../design-system/cx.ts'

export type SelectOption = {
  value: string
  label: string
}

export type SelectProps = {
  label: string
  value: string
  onChange: (value: string) => void
  options: SelectOption[]
  hint?: string
  disabled?: boolean
}

/** A labelled native <select>, styled to sit in the same row as TextField. */
export function Select({ label, value, onChange, options, hint, disabled = false }: SelectProps) {
  const id = useId()
  const hintId = `${id}-hint`

  return (
    // min-w-0 / w-full: a native <select> is otherwise as wide as its longest
    // option, which would push a grid or flex row past the screen edge.
    <div className="flex min-w-0 flex-col gap-1 text-left font-sans">
      <label htmlFor={id} className="text-sm font-medium text-text-heading">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        aria-describedby={hint ? hintId : undefined}
        className={cx(
          'w-full min-w-0 rounded-md border border-border bg-bg px-3 py-2 text-md text-text-heading outline-none',
          'focus:border-accent disabled:cursor-not-allowed disabled:opacity-50',
        )}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {hint && (
        <span id={hintId} className="text-sm text-text">
          {hint}
        </span>
      )}
    </div>
  )
}
