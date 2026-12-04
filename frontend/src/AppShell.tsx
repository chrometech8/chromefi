import { useState, type ReactNode } from 'react'
import { Button } from '@ds'
import { Sidebar } from './Sidebar.tsx'
import { Topbar } from './Topbar.tsx'
import { getBreadcrumb, type ViewKey } from './navItems.tsx'
import type { SessionUser } from './useAuthSession.ts'

const COLLAPSED_STORAGE_KEY = 'chromefi-manager-sidebar-collapsed'

function readStoredCollapsed() {
  try {
    return window.localStorage.getItem(COLLAPSED_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

export type AppShellProps = {
  view: ViewKey
  onNavigate: (view: ViewKey) => void
  user: SessionUser
  signingOut: boolean
  onSignOut: () => void
  impersonatedBy: string | null
  stoppingImpersonation: boolean
  onStopImpersonating: () => void
  children: ReactNode
}

function Breadcrumb({ trail }: { trail: string[] }) {
  if (trail.length === 0) return null
  return (
    <div className="flex h-[40px] shrink-0 items-center gap-1.5 bg-canvas px-4 text-sm text-text sm:px-6">
      {trail.map((label, i) => (
        <span key={label} className="flex items-center gap-1.5">
          {i > 0 && <span className="text-border">/</span>}
          <span className={i === trail.length - 1 ? 'font-semibold text-text-heading' : ''}>{label}</span>
        </span>
      ))}
    </div>
  )
}

function ImpersonationBanner({
  adminEmail,
  stopping,
  onStop,
}: {
  adminEmail: string
  stopping: boolean
  onStop: () => void
}) {
  return (
    <div className="flex h-[40px] shrink-0 items-center justify-center gap-3 border-b border-warning bg-warning-bg px-4 text-sm font-medium text-warning sm:px-6">
      <span>
        Viewing as this account on behalf of <span className="font-semibold">{adminEmail}</span>.
      </span>
      <Button variant="secondary" size="sm" onPress={onStop} loading={stopping}>
        Return to admin
      </Button>
    </div>
  )
}

export function AppShell({
  view,
  onNavigate,
  user,
  signingOut,
  onSignOut,
  impersonatedBy,
  stoppingImpersonation,
  onStopImpersonating,
  children,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(readStoredCollapsed)

  function toggleCollapsed() {
    setCollapsed((current) => {
      const next = !current
      try {
        window.localStorage.setItem(COLLAPSED_STORAGE_KEY, next ? '1' : '0')
      } catch {
        // Private browsing / blocked storage -- the toggle still works for this session.
      }
      return next
    })
  }

  // Admin keeps a section label ("Admin area") above its nav, same as
  // GitLab's own admin area -- the member-facing client portal shows no
  // such label on any page, so this is '' (falsy) rather than "Your work"
  // for that role.
  const sectionLabel = user.role === 'admin' ? 'Admin area' : ''
  const breadcrumbTrail = sectionLabel ? [sectionLabel, ...getBreadcrumb(view)] : getBreadcrumb(view)

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-canvas text-text">
      <Sidebar
        view={view}
        onNavigate={onNavigate}
        isAdmin={user.role === 'admin'}
        isTechnician={user.role === 'technician'}
        sectionLabel={sectionLabel}
        collapsed={collapsed}
        onToggleCollapsed={toggleCollapsed}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {impersonatedBy && (
          <ImpersonationBanner adminEmail={impersonatedBy} stopping={stoppingImpersonation} onStop={onStopImpersonating} />
        )}
        <Topbar user={user} onMenuToggle={() => setMobileOpen(true)} onNavigate={onNavigate} signingOut={signingOut} onSignOut={onSignOut} />
        <Breadcrumb trail={breadcrumbTrail} />
        <main className="min-w-0 flex-1 overflow-y-auto p-4 sm:p-6">{children}</main>
      </div>
    </div>
  )
}
