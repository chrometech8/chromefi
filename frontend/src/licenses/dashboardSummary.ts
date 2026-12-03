import { MACHINE_ISSUE_SEVERITIES, type License, type MachineIssue } from './types.ts'

/** Licenses expiring within this many days are flagged on the dashboard. */
export const EXPIRING_SOON_DAYS = 30

const DAY_MS = 24 * 60 * 60 * 1000

/** Active licenses bound to a router: the member's machines. */
export function memberMachines(licenses: License[]): License[] {
  return licenses.filter((l) => l.status === 'active' && l.deviceId !== '')
}

/** Every machine's health issues in one list, critical first, then by machine. */
export function machineHealth(machines: License[]) {
  const items: { machine: License; issue: MachineIssue }[] = machines.flatMap((machine) =>
    machine.issues.map((issue) => ({ machine, issue })),
  )
  items.sort(
    (a, b) =>
      MACHINE_ISSUE_SEVERITIES.indexOf(a.issue.severity) - MACHINE_ISSUE_SEVERITIES.indexOf(b.issue.severity),
  )
  const count = (severity: MachineIssue['severity']) => items.filter((i) => i.issue.severity === severity).length
  return {
    items,
    critical: count('critical'),
    warning: count('warning'),
    /** Reporting machines with nothing wrong. */
    healthy: machines.filter((m) => m.remoteUpdate.supported && m.issues.length === 0).length,
  }
}

/** Everything the member dashboard counts, from the member's own licenses. */
export function dashboardSummary(licenses: License[], now: number) {
  const machines = memberMachines(licenses)
  const reporting = machines.filter((m) => m.remoteUpdate.supported)
  const online = reporting.filter((m) => m.online)
  const sum = (pick: (m: License) => number | undefined) =>
    online.reduce((total, m) => total + (pick(m) ?? 0), 0)

  const expiringSoon = licenses
    .filter((l) => {
      if (l.status !== 'active' || !l.expiresAt) return false
      const left = new Date(l.expiresAt).getTime() - now
      return left > 0 && left <= EXPIRING_SOON_DAYS * DAY_MS
    })
    .sort((a, b) => (a.expiresAt ?? '').localeCompare(b.expiresAt ?? ''))

  return {
    machines,
    /** Machines whose firmware sends heartbeats (so online/customers are known). */
    reporting: reporting.length,
    online: online.length,
    offline: reporting.filter((m) => !m.online),
    customersOnline: sum((m) => m.deviceStatus?.activeSessions),
    wifiDevices: sum((m) => m.deviceStatus?.wifiClients),
    health: machineHealth(machines),
    upToDate: machines.filter((m) => m.updateAvailable === false).length,
    updating: machines.filter((m) => m.remoteUpdate.state !== 'idle').length,
    licenses: {
      total: licenses.length,
      used: machines.length,
      available: licenses.filter((l) => l.status === 'active' && l.deviceId === '').length,
      inactive: licenses.filter((l) => l.status !== 'active').length,
    },
    expiringSoon,
  }
}

/** Whole days from now until an ISO date (rounded up), for "expires in 3 days". */
export function daysUntil(iso: string, now: number): number {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - now) / DAY_MS))
}
