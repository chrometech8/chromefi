import { useCallback, useEffect, useState } from 'react'
import type { ViewKey } from './navItems.tsx'

function viewFromPath(pathname: string): ViewKey {
  if (pathname === '/members') return 'members'
  if (pathname === '/settings') return 'settings'
  if (pathname === '/license-transfer-logs') return 'license-transfer-logs'
  if (pathname === '/license-offers') return 'license-offers'
  if (pathname === '/purchase-license') return 'purchase-license'
  if (pathname === '/licenses') return 'licenses'
  if (pathname === '/machines') return 'machines'
  if (pathname === '/machines-active') return 'machines-active'
  if (pathname === '/machines-trial') return 'machines-trial'
  if (pathname === '/images-comfast-ew71') return 'images-comfast-ew71'
  if (pathname === '/downloads-comfast-ew71') return 'downloads-comfast-ew71'
  if (pathname === '/images-esp32') return 'images-esp32'
  if (pathname === '/downloads-esp32') return 'downloads-esp32'
  if (pathname === '/images-flasher') return 'images-flasher'
  if (pathname === '/downloads-flasher') return 'downloads-flasher'
  if (pathname === '/images-comfast-ew71-stock') return 'images-comfast-ew71-stock'
  if (pathname === '/downloads-comfast-ew71-stock') return 'downloads-comfast-ew71-stock'
  if (pathname === '/tv') return 'tv'
  return 'dashboard'
}

export function useViewRoute(): [ViewKey, (view: ViewKey, options?: { replace?: boolean }) => void] {
  const [view, setView] = useState<ViewKey>(() => viewFromPath(window.location.pathname))

  useEffect(() => {
    const onPopState = () => setView(viewFromPath(window.location.pathname))
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const navigate = useCallback((next: ViewKey, options?: { replace?: boolean }) => {
    const path = next === 'dashboard' ? '/' : `/${next}`
    if (options?.replace) window.history.replaceState(null, '', path)
    else window.history.pushState(null, '', path)
    setView(next)
  }, [])

  return [view, navigate]
}
