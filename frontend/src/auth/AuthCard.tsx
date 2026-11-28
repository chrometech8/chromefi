import type { ReactNode } from 'react'
import { Card, Text } from '@ds'
import { BrandMark } from '../Brand.tsx'

export type AuthCardProps = {
  title: string
  subtitle: string
  children: ReactNode
  footer?: ReactNode
}

export function AuthCard({ title, subtitle, children, footer }: AuthCardProps) {
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <div className="flex w-full max-w-[26rem] flex-col gap-4">
        <Card padding="lg">
          <div className="flex flex-col gap-6">
            <div className="flex flex-col items-center gap-2 text-center">
              <BrandMark className="size-[56px]" />
              <Text variant="display">{title}</Text>
              <Text muted>{subtitle}</Text>
            </div>
            {children}
          </div>
        </Card>
        {footer}
      </div>
    </main>
  )
}
