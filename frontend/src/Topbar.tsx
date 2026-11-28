import { Avatar, Badge, Button, Text, type BadgeTone } from '@ds'
import type { ViewKey } from './navItems.tsx'
import type { Role, SessionUser } from './useAuthSession.ts'

const roleBadges = {
  admin: { label: 'Admin', tone: 'accent' },
  member: { label: 'Member', tone: 'neutral' },
} satisfies Record<Role, { label: string; tone: BadgeTone }>

export type TopbarProps = {
  user: SessionUser
  onMenuToggle: () => void
  onNavigate: (view: ViewKey) => void
  signingOut: boolean
  onSignOut: () => void
}

export function Topbar({ user, onMenuToggle, onNavigate, signingOut, onSignOut }: TopbarProps) {
  const badge = roleBadges[user.role]
  const displayName = user.name || user.email

  return (
    <header className="flex h-[56px] shrink-0 items-center gap-3 border-b border-border bg-bg px-4 sm:px-6">
      <button
        type="button"
        onClick={onMenuToggle}
        aria-label="Open navigation"
        className="flex size-[32px] shrink-0 cursor-pointer items-center justify-center rounded-md text-text hover:bg-code-bg lg:hidden"
      >
        <svg className="size-[20px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      </button>

      <div className="flex-1" />

      <div className="flex items-center gap-3">
        <Avatar name={displayName} size="sm" />
        <div className="hidden flex-col sm:flex">
          <Text variant="caption">{displayName}</Text>
        </div>
        <Badge tone={badge.tone}>{badge.label}</Badge>
        {user.role === 'admin' && (
          <Button variant="ghost" size="sm" onPress={() => onNavigate('settings')}>
            Settings
          </Button>
        )}
        <Button variant="secondary" size="sm" loading={signingOut} onPress={onSignOut}>
          Sign out
        </Button>
      </div>
    </header>
  )
}
