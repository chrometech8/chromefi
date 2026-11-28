import { useState, type ReactNode } from 'react'
import { Sidebar } from './Sidebar.tsx'
import { Topbar } from './Topbar.tsx'
import type { ViewKey } from './navItems.tsx'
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
  children: ReactNode
}

export function AppShell({ view, onNavigate, user, signingOut, onSignOut, children }: AppShellProps) {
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

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-bg text-text">
      <Sidebar
        view={view}
        onNavigate={onNavigate}
        isAdmin={user.role === 'admin'}
        collapsed={collapsed}
        onToggleCollapsed={toggleCollapsed}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <Topbar user={user} onMenuToggle={() => setMobileOpen(true)} onNavigate={onNavigate} signingOut={signingOut} onSignOut={onSignOut} />
        <main className="min-w-0 flex-1 overflow-y-auto p-4 sm:p-6">{children}</main>
      </div>
    </div>
  )
}
