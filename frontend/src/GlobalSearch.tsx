import { useEffect, useRef, useState } from 'react'
import { apiGet } from './api.ts'
import { getSearchableNavItems, type ViewKey } from './navItems.tsx'
import type { License, UserSearchResult } from './licenses/types.ts'

const SEARCH_DEBOUNCE_MS = 300
const ENTITY_MIN_QUERY_LENGTH = 2
const MAX_RESULTS_PER_SECTION = 5

type GoToResult = { type: 'goto'; key: ViewKey; label: string; groupLabel?: string }
type MemberResult = { type: 'member'; id: number; email: string; name: string }
type LicenseResult = { type: 'license'; id: number; licenseKey: string; ownerEmail: string | null; deviceId: string }
type Result = GoToResult | MemberResult | LicenseResult

export type GlobalSearchProps = {
  isAdmin: boolean
  isTechnician: boolean
  onNavigate: (view: ViewKey) => void
}

export function GlobalSearch({ isAdmin, isTechnician, onNavigate }: GlobalSearchProps) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const [prevTrimmed, setPrevTrimmed] = useState('')
  const [rawMembers, setRawMembers] = useState<MemberResult[]>([])
  const [rawLicenses, setRawLicenses] = useState<LicenseResult[]>([])
  const containerRef = useRef<HTMLDivElement>(null)
  const desktopInputRef = useRef<HTMLInputElement>(null)

  const trimmed = query.trim()
  const entityQueryTooShort = trimmed.length < ENTITY_MIN_QUERY_LENGTH
  const members = entityQueryTooShort ? [] : rawMembers
  const licenses = entityQueryTooShort ? [] : rawLicenses

  const goToResults: GoToResult[] = getSearchableNavItems(isAdmin, isTechnician)
    .filter((item) => trimmed === '' || item.label.toLowerCase().includes(trimmed.toLowerCase()))
    .slice(0, MAX_RESULTS_PER_SECTION)
    .map((item) => ({ type: 'goto', ...item }))

  // Resets the keyboard-selected row whenever the query changes -- adjusting
  // state during render (React's own recommended pattern for this) instead
  // of a dedicated effect, since there's nothing external to synchronize.
  if (trimmed !== prevTrimmed) {
    setPrevTrimmed(trimmed)
    setActiveIndex(0)
  }

  useEffect(() => {
    if (entityQueryTooShort) return
    const timer = setTimeout(() => {
      if (isAdmin) {
        apiGet(`/accounts/search/?q=${encodeURIComponent(trimmed)}`)
          .then(async (response) => {
            if (!response.ok) throw new Error(`HTTP ${response.status}`)
            const data = (await response.json()) as { results: UserSearchResult[] }
            setRawMembers(data.results.slice(0, MAX_RESULTS_PER_SECTION).map((u) => ({ type: 'member', ...u })))
          })
          .catch(() => setRawMembers([]))
      }
      const licensesPath = isAdmin ? '/licenses/' : '/licenses/mine/'
      apiGet(`${licensesPath}?q=${encodeURIComponent(trimmed)}`)
        .then(async (response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const data = (await response.json()) as License[]
          setRawLicenses(
            data.slice(0, MAX_RESULTS_PER_SECTION).map((lic) => ({
              type: 'license',
              id: lic.id,
              licenseKey: lic.licenseKey,
              ownerEmail: lic.ownerEmail,
              deviceId: lic.deviceId,
            })),
          )
        })
        .catch(() => setRawLicenses([]))
    }, SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [trimmed, isAdmin, entityQueryTooShort])

  useEffect(() => {
    if (!open) return
    function onClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [open])

  const allResults: Result[] = [...goToResults, ...members, ...licenses]
  const membersStartIndex = goToResults.length
  const licensesStartIndex = membersStartIndex + members.length

  function navigateTo(result: Result) {
    onNavigate(result.type === 'goto' ? result.key : result.type === 'member' ? 'members' : 'licenses')
    setQuery('')
    setOpen(false)
    desktopInputRef.current?.blur()
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      setOpen(false)
      desktopInputRef.current?.blur()
      return
    }
    if (!open || allResults.length === 0) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((i) => (i + 1) % allResults.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((i) => (i - 1 + allResults.length) % allResults.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const result = allResults[activeIndex]
      if (result) navigateTo(result)
    }
  }

  function renderInput(autoFocus: boolean) {
    return (
      <>
        <svg className="size-[16px] shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="11" cy="11" r="7.25" strokeWidth={1.75} />
          <line x1="21" y1="21" x2="16.4" y2="16.4" strokeLinecap="round" strokeWidth={1.75} />
        </svg>
        <input
          ref={autoFocus ? undefined : desktopInputRef}
          autoFocus={autoFocus}
          type="text"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder="Search or go to..."
          className="w-full truncate bg-transparent text-sm text-topbar-text-heading placeholder-topbar-text outline-none"
        />
      </>
    )
  }

  function renderResults() {
    return (
      <>
        {allResults.length === 0 && <div className="px-3 py-4 text-sm text-text">No matches for "{trimmed}".</div>}

        {goToResults.length > 0 && (
          <div className="pb-1">
            <div className="px-3 pt-2 pb-1 text-xs font-semibold tracking-wide text-text uppercase">Go to</div>
            {goToResults.map((result, i) => (
              <button
                key={result.key}
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => navigateTo(result)}
                onMouseEnter={() => setActiveIndex(i)}
                className={[
                  'flex w-full items-center gap-1.5 px-3 py-2 text-left text-sm',
                  i === activeIndex ? 'bg-accent-bg text-accent' : 'text-text',
                ].join(' ')}
              >
                {result.groupLabel && <span className="text-text">{result.groupLabel} /</span>}
                <span className="font-medium text-text-heading">{result.label}</span>
              </button>
            ))}
          </div>
        )}

        {members.length > 0 && (
          <div className="border-t border-border pb-1">
            <div className="px-3 pt-2 pb-1 text-xs font-semibold tracking-wide text-text uppercase">Members</div>
            {members.map((result, i) => {
              const index = membersStartIndex + i
              return (
                <button
                  key={result.id}
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => navigateTo(result)}
                  onMouseEnter={() => setActiveIndex(index)}
                  className={[
                    'flex w-full flex-col px-3 py-2 text-left text-sm',
                    index === activeIndex ? 'bg-accent-bg text-accent' : 'text-text',
                  ].join(' ')}
                >
                  <span className="font-medium text-text-heading">{result.name || result.email}</span>
                  {result.name && <span className="text-xs text-text">{result.email}</span>}
                </button>
              )
            })}
          </div>
        )}

        {licenses.length > 0 && (
          <div className="border-t border-border">
            <div className="px-3 pt-2 pb-1 text-xs font-semibold tracking-wide text-text uppercase">Licenses</div>
            {licenses.map((result, i) => {
              const index = licensesStartIndex + i
              return (
                <button
                  key={result.id}
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => navigateTo(result)}
                  onMouseEnter={() => setActiveIndex(index)}
                  className={[
                    'flex w-full flex-col px-3 py-2 text-left text-sm',
                    index === activeIndex ? 'bg-accent-bg text-accent' : 'text-text',
                  ].join(' ')}
                >
                  <span className="font-medium text-text-heading">{result.licenseKey}</span>
                  <span className="text-xs text-text">
                    {result.ownerEmail ?? 'Unassigned'}
                    {result.deviceId ? ` · ${result.deviceId}` : ''}
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </>
    )
  }

  return (
    <div ref={containerRef} className="contents">
      {/* Mobile (<sm): a compact icon button that expands into a full-width
          overlay bar covering the whole header -- there isn't room to show
          an inline search box next to the logo, badge and action icons at
          phone widths, so it doesn't try to. */}
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Search"
          className="flex size-[32px] shrink-0 cursor-pointer items-center justify-center rounded-md text-topbar-text hover:bg-topbar-hover sm:hidden"
        >
          <svg className="size-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="11" cy="11" r="7.25" strokeWidth={1.75} />
            <line x1="21" y1="21" x2="16.4" y2="16.4" strokeLinecap="round" strokeWidth={1.75} />
          </svg>
        </button>
      )}
      {open && (
        <div className="fixed inset-x-0 top-0 z-40 flex h-[52px] items-center gap-2 border-b border-topbar-border bg-topbar px-3 sm:hidden">
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              setQuery('')
            }}
            aria-label="Close search"
            className="flex size-[32px] shrink-0 cursor-pointer items-center justify-center rounded-md text-topbar-text hover:bg-topbar-hover"
          >
            <svg className="size-[20px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.75 19.5L8.25 12l7.5-7.5" />
            </svg>
          </button>
          <div className="flex flex-1 items-center gap-2 rounded-md bg-topbar-hover px-3 py-1.5 text-topbar-text">
            {renderInput(true)}
          </div>
        </div>
      )}
      {open && (
        <div className="fixed inset-x-0 top-[52px] z-40 max-h-[calc(100dvh-52px)] overflow-y-auto border-b border-border bg-bg py-1 text-left shadow-md sm:hidden">
          {renderResults()}
        </div>
      )}

      {/* Tablet/desktop (sm+): the original inline search box, unaffected. */}
      <div className="relative hidden flex-1 justify-center px-2 sm:flex">
        <div className="flex w-full max-w-[480px] items-center gap-2 rounded-md bg-topbar-hover px-3 py-1.5 text-topbar-text focus-within:ring-2 focus-within:ring-accent">
          {renderInput(false)}
        </div>
        {open && (
          <div className="absolute top-[calc(100%+4px)] w-full max-w-[480px] overflow-hidden rounded-md border border-border bg-bg py-1 text-left shadow-md">
            {renderResults()}
          </div>
        )}
      </div>
    </div>
  )
}
