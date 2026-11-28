import type { ReactNode } from 'react'
import { cx } from '../design-system/cx.ts'

export const BADGE_TONES = ['neutral', 'accent', 'success', 'danger', 'warning'] as const

export type BadgeTone = (typeof BADGE_TONES)[number]

export type BadgeProps = {
  children: ReactNode
  tone?: BadgeTone
}

const toneClasses = {
  neutral: 'border-border bg-code-bg text-text-heading',
  accent: 'border-accent-border bg-accent-bg text-accent',
  success: 'border-success bg-success-bg text-success',
  danger: 'border-danger bg-danger-bg text-danger',
  warning: 'border-warning bg-warning-bg text-warning',
} satisfies Record<BadgeTone, string>

export function Badge({ children, tone = 'neutral' }: BadgeProps) {
  return (
    <span
      className={cx(
        'inline-flex items-center rounded-full border px-2 py-1 font-sans text-sm leading-none font-medium',
        toneClasses[tone],
      )}
    >
      {children}
    </span>
  )
}
