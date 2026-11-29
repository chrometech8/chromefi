import type { ReactNode } from 'react'
import { Text } from '@ds'
import { BrandMark } from '../Brand.tsx'

export type AuthCardProps = {
  title: string
  subtitle: string
  children: ReactNode
  footer?: ReactNode
}

export function AuthCard({ title, subtitle, children, footer }: AuthCardProps) {
  return (
    <main className="auth-dark-scope flex flex-1 items-center justify-center p-6 text-text">
      <div className="flex w-full max-w-[22rem] flex-col gap-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <BrandMark className="size-[64px]" />
          <Text variant="display">{title}</Text>
          <Text muted>{subtitle}</Text>
        </div>
        {children}
        {footer}
      </div>
    </main>
  )
}
