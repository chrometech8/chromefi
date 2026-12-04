import { useCallback, useEffect, useState } from 'react'
import { API_BASE } from './api.ts'

export type Role = 'admin' | 'member' | 'technician'

export type SessionUser = { email: string; name: string; role: Role; isDistributor: boolean }

export type AuthSession =
  | { status: 'loading' }
  | { status: 'unreachable'; message: string }
  | { status: 'anonymous' }
  // impersonatedBy is the admin's own email while this session is "being"
  // a member (accounts.views.MemberImpersonateView) -- null the rest of
  // the time.
  | { status: 'authenticated'; user: SessionUser; impersonatedBy: string | null }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function parseUser(value: unknown): SessionUser {
  if (
    isRecord(value) &&
    typeof value.email === 'string' &&
    typeof value.name === 'string' &&
    (value.role === 'admin' || value.role === 'member' || value.role === 'technician')
  ) {
    return { email: value.email, name: value.name, role: value.role, isDistributor: value.isDistributor === true }
  }
  throw new Error('Session response has an unexpected user shape')
}

function parseSession(body: unknown): Extract<AuthSession, { status: 'anonymous' | 'authenticated' }> {
  if (isRecord(body)) {
    if (body.status === 'anonymous') return { status: 'anonymous' }
    if (body.status === 'authenticated') {
      return {
        status: 'authenticated',
        user: parseUser(body.user),
        impersonatedBy: typeof body.impersonatedBy === 'string' ? body.impersonatedBy : null,
      }
    }
  }
  throw new Error('Session response has an unexpected shape')
}

export function useAuthSession(): { session: AuthSession; refetch: () => void } {
  const [session, setSession] = useState<AuthSession>({ status: 'loading' })
  const [generation, setGeneration] = useState(0)

  useEffect(() => {
    const controller = new AbortController()

    fetch(`${API_BASE}/auth/session/`, { credentials: 'include', signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        setSession(parseSession(await response.json()))
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setSession({ status: 'unreachable', message: error instanceof Error ? error.message : String(error) })
      })

    return () => controller.abort()
  }, [generation])

  const refetch = useCallback(() => {
    setSession((current) => (current.status === 'unreachable' ? { status: 'loading' } : current))
    setGeneration((n) => n + 1)
  }, [])

  return { session, refetch }
}
