import { useState } from 'react'
import { BrandMark, BrandWordmark } from './Brand.tsx'
import { navItems, type NavItem, type NavLeaf, type ViewKey } from './navItems.tsx'

export type SidebarProps = {
  view: ViewKey
  onNavigate: (view: ViewKey) => void
  isAdmin: boolean
  collapsed: boolean
  onToggleCollapsed: () => void
  mobileOpen: boolean
  onCloseMobile: () => void
}

type NavListProps = {
  view: ViewKey
  onNavigate: (view: ViewKey) => void
  isAdmin: boolean
  collapsed: boolean
  onNavigated?: () => void
}

function NavList({ view, onNavigate, isAdmin, collapsed, onNavigated }: NavListProps) {
  const visibleItems = navItems.filter((item) => (!item.adminOnly || isAdmin) && (!item.memberOnly || !isAdmin))

  // Starts expanded for whichever group (if any) contains the current view,
  // so landing directly on a child page (a bookmark, a refresh) never shows
  // it hidden under a collapsed parent.
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => {
    const initial = new Set<string>()
    for (const item of visibleItems) {
      if (item.children?.some((child) => child.key === view)) initial.add(item.key)
    }
    return initial
  })

  function toggleExpanded(key: string) {
    setExpandedKeys((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const renderLeaf = (item: NavLeaf) => {
    const active = item.key === view
    return (
      <button
        key={item.key}
        type="button"
        title={collapsed ? item.label : undefined}
        onClick={() => {
          onNavigate(item.key)
          onNavigated?.()
        }}
        className={[
          'flex w-full cursor-pointer items-center rounded-md text-left text-md font-medium transition-colors',
          collapsed ? 'justify-center px-2 py-2' : 'gap-3 px-3 py-2',
          active ? 'bg-accent-bg text-accent' : 'text-text hover:bg-code-bg hover:text-text-heading',
        ].join(' ')}
      >
        {item.icon}
        {!collapsed && <span className="flex-1">{item.label}</span>}
      </button>
    )
  }

  const renderItem = (item: NavItem) => {
    if (!item.children) return renderLeaf(item)

    const visibleChildren = item.children.filter(
      (child) => (!child.adminOnly || isAdmin) && (!child.memberOnly || !isAdmin),
    )
    const childActive = visibleChildren.some((child) => child.key === view)
    const expanded = childActive || expandedKeys.has(item.key)

    return (
      <div key={item.key}>
        <button
          type="button"
          title={collapsed ? item.label : undefined}
          onClick={() => {
            // Collapsed sidebar has no room to show children inline -- go straight to the first one.
            if (collapsed) {
              onNavigate(visibleChildren[0].key)
              onNavigated?.()
            } else {
              toggleExpanded(item.key)
            }
          }}
          aria-expanded={collapsed ? undefined : expanded}
          className={[
            'flex w-full cursor-pointer items-center rounded-md text-left text-md font-medium transition-colors',
            collapsed ? 'justify-center px-2 py-2' : 'gap-3 px-3 py-2',
            childActive ? 'text-accent' : 'text-text hover:bg-code-bg hover:text-text-heading',
          ].join(' ')}
        >
          {item.icon}
          {!collapsed && (
            <>
              <span className="flex-1">{item.label}</span>
              <svg
                aria-hidden
                className={['size-[16px] shrink-0 transition-transform', expanded ? 'rotate-90' : ''].join(' ')}
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M9 5l7 7-7 7" />
              </svg>
            </>
          )}
        </button>
        {!collapsed && expanded && (
          <div className="mt-[2px] flex flex-col gap-[2px] border-l border-border pl-3">
            {visibleChildren.map((child) => renderLeaf(child))}
          </div>
        )}
      </div>
    )
  }

  return <nav className="flex flex-col gap-[2px] px-3 py-4">{visibleItems.map(renderItem)}</nav>
}

export function Sidebar({ view, onNavigate, isAdmin, collapsed, onToggleCollapsed, mobileOpen, onCloseMobile }: SidebarProps) {
  return (
    <>
      {/* Desktop: static sidebar */}
      <aside
        className={[
          'relative hidden shrink-0 flex-col border-r border-border bg-code-bg transition-[width] duration-200 lg:flex',
          collapsed ? 'w-[64px]' : 'w-[240px]',
        ].join(' ')}
      >
        <div className={['flex items-center border-b border-border px-4 py-4', collapsed ? 'justify-center px-2' : ''].join(' ')}>
          {collapsed ? <BrandMark className="size-[28px]" /> : <BrandWordmark />}
        </div>
        <div className="flex-1 overflow-y-auto">
          <NavList view={view} onNavigate={onNavigate} isAdmin={isAdmin} collapsed={collapsed} />
        </div>

        <button
          type="button"
          onClick={onToggleCollapsed}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="absolute top-[64px] -right-[14px] z-30 flex size-[28px] cursor-pointer items-center justify-center rounded-full border border-border bg-bg text-text shadow-sm transition hover:text-text-heading"
        >
          <svg
            className={['size-[14px] transition-transform duration-200', collapsed ? 'rotate-180' : ''].join(' ')}
            fill="currentColor"
            viewBox="0 0 24 24"
            aria-hidden
          >
            <path d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z" />
          </svg>
        </button>
      </aside>

      {/* Mobile: slide-over drawer */}
      {mobileOpen && <div className="fixed inset-0 z-20 bg-black/50 lg:hidden" onClick={onCloseMobile} aria-hidden="true" />}
      <aside
        className={[
          'fixed inset-y-0 left-0 z-30 flex w-[256px] flex-col bg-bg shadow-lg transition-transform duration-200 lg:hidden',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
        ].join(' ')}
        aria-label="Navigation"
      >
        <div className="flex items-center border-b border-border px-4 py-4">
          <BrandWordmark />
        </div>
        <div className="flex-1 overflow-y-auto">
          <NavList view={view} onNavigate={onNavigate} isAdmin={isAdmin} collapsed={false} onNavigated={onCloseMobile} />
        </div>
      </aside>
    </>
  )
}
