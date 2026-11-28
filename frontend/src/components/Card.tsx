import type { ReactNode } from 'react'
import { cx } from '../design-system/cx.ts'

export const CARD_PADDINGS = ['sm', 'md', 'lg'] as const

export type CardPadding = (typeof CARD_PADDINGS)[number]

export type CardProps = {
  children: ReactNode
  padding?: CardPadding
}

const paddingClasses = {
  sm: 'p-3',
  md: 'p-4',
  lg: 'p-6',
} satisfies Record<CardPadding, string>

export function Card({ children, padding = 'md' }: CardProps) {
  return (
    <div className={cx('rounded-lg border border-border bg-bg text-left shadow-sm', paddingClasses[padding])}>
      {children}
    </div>
  )
}
