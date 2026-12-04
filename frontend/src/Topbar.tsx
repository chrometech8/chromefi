import { Avatar, Badge, type BadgeTone } from '@ds'
import { BrandMark } from './Brand.tsx'
import { GlobalSearch } from './GlobalSearch.tsx'
import type { ViewKey } from './navItems.tsx'
import type { SessionUser } from './useAuthSession.ts'

/** A member account reads as "Regular Account" until it's promoted to
 * distributor (see payments.pricing's own reasoning) -- "Member" was the
 * account ROLE (vs. admin), not this account-type concept, so this is
 * its own lookup rather than reusing roleBadges keyed by Role. */
function accountBadge(user: SessionUser): { label: string; tone: BadgeTone } {
  if (user.role === 'admin') return { label: 'Admin', tone: 'accent' }
  if (user.role === 'technician') return { label: 'Technician', tone: 'accent' }
  return user.isDistributor ? { label: 'Distributor Account', tone: 'success' } : { label: 'Regular Account', tone: 'neutral' }
}

export type TopbarProps = {
  user: SessionUser
  onMenuToggle: () => void
  onNavigate: (view: ViewKey) => void
  signingOut: boolean
  onSignOut: () => void
}

export function Topbar({ user, onMenuToggle, onNavigate, signingOut, onSignOut }: TopbarProps) {
  const badge = accountBadge(user)
  const displayName = user.name || user.email

  return (
    <header className="flex h-[52px] shrink-0 items-center gap-3 border-b border-topbar-border bg-topbar px-3 sm:px-4">
      <button
        type="button"
        onClick={onMenuToggle}
        aria-label="Open navigation"
        className="flex size-[32px] shrink-0 cursor-pointer items-center justify-center rounded-md text-topbar-text hover:bg-topbar-hover lg:hidden"
      >
        <svg className="size-[20px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      </button>

      {/* Header logo -- same placement as GitLab's own, always visible at
          every breakpoint, not tucked into the sidebar. */}
      <BrandMark className="size-[28px] shrink-0" />

      <GlobalSearch isAdmin={user.role === 'admin'} isTechnician={user.role === 'technician'} onNavigate={onNavigate} />

      <div className="flex items-center gap-3">
        <Badge tone={badge.tone}>{badge.label}</Badge>
        {user.role === 'admin' && (
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            title="Settings"
            className="flex size-[32px] shrink-0 cursor-pointer items-center justify-center rounded-md text-topbar-text hover:bg-topbar-hover hover:text-topbar-text-heading"
          >
            <svg className="size-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.75}
                d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
              />
            </svg>
          </button>
        )}
        <button
          type="button"
          onClick={onSignOut}
          disabled={signingOut}
          title="Sign out"
          aria-busy={signingOut || undefined}
          className="flex size-[32px] shrink-0 cursor-pointer items-center justify-center rounded-md text-topbar-text hover:bg-topbar-hover hover:text-topbar-text-heading disabled:cursor-not-allowed disabled:opacity-50"
        >
          {signingOut ? (
            <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
          ) : (
            <svg className="size-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.75}
                d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15M12 9l3 3m0 0l-3 3m3-3H3"
              />
            </svg>
          )}
        </button>
        <div className="flex items-center gap-2 border-l border-topbar-border pl-3">
          <Avatar name={displayName} size="sm" />
          <span className="hidden text-sm text-topbar-text-heading sm:inline">{displayName}</span>
        </div>
      </div>
    </header>
  )
}
