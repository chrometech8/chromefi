import type { ReactNode } from 'react'
import { cx } from '../design-system/cx.ts'

export const ALERT_TONES = ['info', 'success', 'warning', 'danger'] as const

export type AlertTone = (typeof ALERT_TONES)[number]

export type AlertProps = {
  children: ReactNode
  tone?: AlertTone
}

const toneClasses = {
  info: 'border-accent-border bg-accent-bg text-accent',
  success: 'border-success bg-success-bg text-success',
  warning: 'border-warning bg-warning-bg text-warning',
  danger: 'border-danger bg-danger-bg text-danger',
} satisfies Record<AlertTone, string>

export function Alert({ children, tone = 'info' }: AlertProps) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cx('flex gap-3 rounded-lg border p-4 text-left font-sans text-sm', toneClasses[tone])}
    >
      {children}
    </div>
  )
}
