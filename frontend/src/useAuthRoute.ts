import { useCallback, useEffect, useState } from 'react'

export type AuthRoute = 'login' | 'signup' | 'forgot-password' | 'reset-password'

function routeFromPath(pathname: string): AuthRoute {
  if (pathname === '/signup') return 'signup'
  if (pathname === '/forgot-password') return 'forgot-password'
  if (pathname === '/reset-password') return 'reset-password'
  return 'login'
}

/** Minimal client-side router for the handful of anonymous-area screens --
 * no library, since this app has no other multi-page needs yet. Reset
 * Password is special: it's only ever entered from an emailed link that
 * already carries ?uid=&token=, so nothing here ever navigates *to* it;
 * ResetPasswordPage reads those query params itself. */
export function useAuthRoute(): [AuthRoute, (route: AuthRoute) => void] {
  const [route, setRoute] = useState<AuthRoute>(() => routeFromPath(window.location.pathname))

  useEffect(() => {
    const onPopState = () => setRoute(routeFromPath(window.location.pathname))
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const navigate = useCallback((next: AuthRoute) => {
    const path = next === 'login' ? '/' : `/${next}`
    window.history.pushState(null, '', path)
    setRoute(next)
  }, [])

  return [route, navigate]
}
