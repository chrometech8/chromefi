import { useCallback, useEffect, useState } from 'react'
import { apiGet } from '../api.ts'
import type { License } from './types.ts'

/** How often an open Machines page re-reads the list, so Online/Offline,
 * status reports and a queued "Update now" move along without a reload.
 * Routers send a heartbeat every 2 minutes. */
const REFRESH_MS = 30_000

/** Loads a machine (license) list and keeps it fresh while the page is open. */
export function useMachineList(path: string) {
  const [licenses, setLicenses] = useState<License[] | undefined>()
  const [error, setError] = useState<string>()

  useEffect(() => {
    let cancelled = false
    const load = (initial: boolean) =>
      apiGet(path)
        .then(async (response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const rows = (await response.json()) as License[]
          if (!cancelled) {
            setLicenses(rows)
            setError(undefined)
          }
        })
        .catch((err: unknown) => {
          // A failed background refresh keeps showing the last good list.
          if (!cancelled && initial) setError(err instanceof Error ? err.message : String(err))
        })
    void load(true)
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(false)
    }, REFRESH_MS)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [path])

  /** Swap in one row the server just returned (after Update now / Cancel). */
  const replace = useCallback((updated: License) => {
    setLicenses((current) => current?.map((l) => (l.id === updated.id ? updated : l)))
  }, [])

  return { licenses, error, replace }
}
