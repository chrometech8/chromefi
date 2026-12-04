import { useState } from 'react'
import { BrandWordmark } from './Brand.tsx'
import { isNavItemVisible, navItems, type NavItem, type NavLeaf, type ViewKey } from './navItems.tsx'

export type SidebarProps = {
  view: ViewKey
  onNavigate: (view: ViewKey) => void
  isAdmin: boolean
  isTechnician: boolean
  sectionLabel: string
  collapsed: boolean
  onToggleCollapsed: () => void
  mobileOpen: boolean
  onCloseMobile: () => void
}

type NavListProps = {
  view: ViewKey
  onNavigate: (view: ViewKey) => void
  isAdmin: boolean
  isTechnician: boolean
  collapsed: boolean
  onNavigated?: () => void
}

function NavList({ view, onNavigate, isAdmin, isTechnician, collapsed, onNavigated }: NavListProps) {
  const visibleItems = navItems.filter((item) => isNavItemVisible(item, isAdmin, isTechnician))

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
          'flex w-full cursor-pointer items-center rounded-md border-l-2 text-left text-md transition-colors',
          collapsed ? 'justify-center border-l-0 px-2 py-2' : 'gap-3 py-2 pr-3 pl-[10px]',
          active
            ? 'border-accent bg-accent-bg font-semibold text-accent'
            : 'border-transparent font-normal text-text hover:bg-code-bg hover:text-text-heading',
        ].join(' ')}
      >
        {item.icon}
        {!collapsed && <span className="flex-1">{item.label}</span>}
      </button>
    )
  }

  const renderItem = (item: NavItem) => {
    if (!item.children) return renderLeaf(item)

    const visibleChildren = item.children.filter((child) => isNavItemVisible(child, isAdmin, isTechnician))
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
            'flex w-full cursor-pointer items-center rounded-md text-left text-md transition-colors',
            collapsed ? 'justify-center px-2 py-2' : 'gap-3 px-3 py-2',
            childActive ? 'font-semibold text-accent' : 'font-normal text-text hover:bg-code-bg hover:text-text-heading',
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

export function Sidebar({
  view,
  onNavigate,
  isAdmin,
  isTechnician,
  sectionLabel,
  collapsed,
  onToggleCollapsed,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  return (
    <>
      {/* Desktop: static sidebar -- light gray canvas (not the dark topbar,
          not pure white either -- same "light sidebar + dark header"
          combination as GitLab, with content panels (Card) staying white
          so they visually pop off this canvas). Brand mark lives in the
          topbar, not here -- same placement as GitLab's own header logo. */}
      <aside
        className={[
          'relative hidden shrink-0 flex-col border-r border-border bg-canvas transition-[width] duration-200 lg:flex',
          collapsed ? 'w-[64px]' : 'w-[240px]',
        ].join(' ')}
      >
        {!collapsed && sectionLabel && (
          <div className="px-3 pt-4 pb-1 text-md font-bold text-text-heading">{sectionLabel}</div>
        )}
        <div className="flex-1 overflow-y-auto pt-1">
          <NavList view={view} onNavigate={onNavigate} isAdmin={isAdmin} isTechnician={isTechnician} collapsed={collapsed} />
        </div>

        {/* Bottom-of-sidebar row, same placement as GitLab's own "Collapse
            sidebar" item -- not a floating edge button. */}
        <div className="px-3 py-3">
          <button
            type="button"
            onClick={onToggleCollapsed}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={[
              'flex w-full cursor-pointer items-center rounded-md text-left text-md font-normal text-text transition-colors hover:bg-code-bg hover:text-text-heading',
              collapsed ? 'justify-center px-2 py-2' : 'gap-3 px-3 py-2',
            ].join(' ')}
          >
            <svg
              className={['size-[20px] shrink-0 transition-transform duration-200', collapsed ? 'rotate-180' : ''].join(' ')}
              fill="currentColor"
              viewBox="0 0 24 24"
              aria-hidden
            >
              <path d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z" />
            </svg>
            {!collapsed && <span className="flex-1">Collapse sidebar</span>}
          </button>
        </div>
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
          <NavList
            view={view}
            onNavigate={onNavigate}
            isAdmin={isAdmin}
            isTechnician={isTechnician}
            collapsed={false}
            onNavigated={onCloseMobile}
          />
        </div>
      </aside>
    </>
  )
}
