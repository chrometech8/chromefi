import { useEffect, useState, type ReactNode } from 'react'
import { Alert, Badge, Button, Card, Spinner, Text } from '@ds'
import { apiGet } from './api.ts'
import { dashboardSummary, daysUntil, EXPIRING_SOON_DAYS, machineHealth } from './licenses/dashboardSummary.ts'
import { FirmwareUpdateAlert } from './licenses/firmware.tsx'
import { MachineIssueItem } from './licenses/machine.tsx'
import { formatAgo, formatDuration } from './licenses/machineFormat.ts'
import type { License, LicenseTransferLog, TransferOffer } from './licenses/types.ts'
import { useMachineList } from './licenses/useMachineList.ts'
import { useNow } from './licenses/useNow.ts'
import type { ViewKey } from './navItems.tsx'
import type { SessionUser } from './useAuthSession.ts'

/** Machines listed on the dashboard; the Machines page has them all. */
const MACHINE_LIST_LIMIT = 6
const TRANSFER_LIST_LIMIT = 5

type MemberDashboardPageProps = {
  user: SessionUser
  onNavigate: (view: ViewKey) => void
}

/** Optional extras: the dashboard still works if either can't load. */
function useOptionalList<T>(path: string): T[] | undefined {
  const [rows, setRows] = useState<T[]>()
  useEffect(() => {
    let cancelled = false
    apiGet(path)
      .then(async (response) => {
        if (response.ok && !cancelled) setRows((await response.json()) as T[])
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [path])
  return rows
}

function Tile({ label, value, note }: { label: string; value: ReactNode; note: string }) {
  return (
    <Card>
      <Text variant="caption" muted>
        {label.toUpperCase()}
      </Text>
      <div className="mt-1 font-heading text-xl font-medium text-accent">{value}</div>
      <span className="text-sm text-text">{note}</span>
    </Card>
  )
}

function SectionHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 pb-3">
      <Text variant="title">{title}</Text>
      {action}
    </div>
  )
}

/** One-line summary of a machine for the dashboard list. */
function MachineRow({ machine, now }: { machine: License; now: number }) {
  const status = machine.deviceStatus
  let detail: string
  let state: ReactNode
  if (!machine.remoteUpdate.supported) {
    detail = 'Live status starts after its next firmware update'
    state = <Badge>No reports yet</Badge>
  } else if (!machine.online) {
    detail = machine.lastHeartbeatAt ? `Last report ${formatAgo(machine.lastHeartbeatAt, now)}` : 'No report yet'
    state = <Badge tone="danger">Offline</Badge>
  } else {
    detail = [
      `${status?.activeSessions ?? 0} customers online`,
      `${status?.wifiClients ?? 0} Wi-Fi devices`,
      status?.cpuPct !== undefined && `CPU ${status.cpuPct}%`,
      status?.memTotalKb && status.memAvailableKb !== undefined
        ? `memory ${Math.round(((status.memTotalKb - status.memAvailableKb) * 100) / status.memTotalKb)}% used`
        : false,
      status?.uptimeSecs !== undefined && `up ${formatDuration(status.uptimeSecs)}`,
    ]
      .filter(Boolean)
      .join(' · ')
    state = <Badge tone="success">Online</Badge>
  }

  const critical = machine.issues.filter((i) => i.severity === 'critical').length
  const warnings = machine.issues.length - critical
  let health: ReactNode = null
  if (machine.online && critical > 0) health = <Badge tone="danger">{critical} critical</Badge>
  else if (machine.online && warnings > 0)
    health = <Badge tone="warning">{warnings === 1 ? '1 warning' : `${warnings} warnings`}</Badge>

  let firmware: ReactNode
  if (machine.remoteUpdate.state !== 'idle') firmware = <Badge tone="accent">Updating</Badge>
  else if (machine.updateAvailable === false) firmware = <Badge>v{machine.firmwareVersion}</Badge>
  else firmware = <Badge tone="warning">Update available</Badge>

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="font-mono text-sm text-text-heading">{machine.deviceId}</span>
        <span className="text-sm text-text">{detail}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {state}
        {health}
        {firmware}
      </div>
    </li>
  )
}

/** Every issue on every machine, so the owner sees what needs doing first. */
type HealthCardProps = {
  health: ReturnType<typeof machineHealth>
  reporting: number
  onNavigate: (view: ViewKey) => void
}

function HealthCard({ health, reporting, onNavigate }: HealthCardProps) {
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  return (
    <Card>
      <SectionHeader
        title="Machine health"
        action={
          <Button variant="ghost" size="sm" onPress={() => onNavigate('machines')}>
            Machine details
          </Button>
        }
      />
      {reporting === 0 ? (
        <Text variant="caption" muted>
          Health checks start once a machine runs the latest firmware: memory, CPU, storage, Wi-Fi addresses, the
          portal, DNS and the coinslot, every 2 minutes.
        </Text>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {health.critical > 0 && (
              <Badge tone="danger">{plural(health.critical, 'critical issue', 'critical issues')}</Badge>
            )}
            {health.warning > 0 && (
              <Badge tone="warning">{plural(health.warning, 'warning', 'warnings')}</Badge>
            )}
            <Badge tone="success">{plural(health.healthy, 'machine healthy', 'machines healthy')}</Badge>
          </div>
          {health.items.length === 0 ? (
            <Text variant="caption" muted>
              No problems found: memory, CPU, storage, Wi-Fi addresses, portal, DNS and coinslot all look fine.
            </Text>
          ) : (
            <ul className="m-0 list-none divide-y divide-border p-0">
              {health.items.map(({ machine, issue }) => (
                <MachineIssueItem key={`${machine.id}-${issue.code}`} issue={issue} machine={machine.deviceId} />
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  )
}

function LicenseFact({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-sm text-text">{label}</dt>
      <dd className="m-0 font-heading text-lg text-text-heading">{value}</dd>
    </div>
  )
}

export function MemberDashboardPage({ user, onNavigate }: MemberDashboardPageProps) {
  const { licenses, error } = useMachineList('/licenses/mine/')
  const offers = useOptionalList<TransferOffer>('/licenses/transfer-offers/mine/')
  const transfers = useOptionalList<LicenseTransferLog>('/licenses/transfer-logs/')
  const now = useNow()

  if (error) return <Alert tone="danger">Could not load dashboard data ({error}).</Alert>
  if (!licenses) return <Spinner fullPage />

  const s = dashboardSummary(licenses, now)
  const pendingOffers = offers?.filter((o) => o.status === 'pending') ?? []
  const noReports = s.reporting === 0
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Text variant="display">Welcome, {user.name || user.email}</Text>
        <Text variant="caption" muted>
          Your PisoWifi machines and licenses at a glance. Live numbers refresh every 30 seconds.
        </Text>
      </div>

      {pendingOffers.length > 0 && (
        <Alert tone="info">
          <div className="flex w-full flex-wrap items-center justify-between gap-3">
            <span>
              {plural(pendingOffers.length, 'license transfer is', 'license transfers are')} waiting for your answer.
            </span>
            <Button variant="secondary" size="sm" onPress={() => onNavigate('license-offers')}>
              Review offers
            </Button>
          </div>
        </Alert>
      )}
      {s.health.critical > 0 && (
        <Alert tone="danger">
          {plural(s.health.critical, 'critical issue needs', 'critical issues need')} attention:{' '}
          {s.health.items
            .filter((i) => i.issue.severity === 'critical')
            .map((i) => `${i.issue.title} on ${i.machine.deviceId}`)
            .join(', ')}
          . Details are under Machine health below.
        </Alert>
      )}
      {s.expiringSoon.length > 0 && (
        <Alert tone="warning">
          <div className="flex w-full flex-wrap items-center justify-between gap-3">
            <span>
              {s.expiringSoon
                .map((l) => `${l.licenseKey} expires in ${plural(daysUntil(l.expiresAt ?? '', now), 'day', 'days')}`)
                .join('; ')}
              .
            </span>
            <Button variant="secondary" size="sm" onPress={() => onNavigate('purchase-license')}>
              Buy a license
            </Button>
          </div>
        </Alert>
      )}
      <FirmwareUpdateAlert rows={s.machines} scope="mine" />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Tile
          label="Machines online"
          value={noReports ? '—' : `${s.online} / ${s.reporting}`}
          note={
            noReports
              ? 'Shows once a machine runs the latest firmware'
              : s.reporting < s.machines.length
                ? `${s.machines.length - s.reporting} not reporting yet`
                : 'Checked every 2 minutes'
          }
        />
        <Tile
          label="Customers online"
          value={noReports ? '—' : s.customersOnline}
          note="Paid sessions with time left"
        />
        <Tile label="Wi-Fi devices" value={noReports ? '—' : s.wifiDevices} note="Connected to your machines now" />
        <Tile
          label="Up to date"
          value={`${s.upToDate} / ${s.machines.length}`}
          note={s.updating > 0 ? `${s.updating} updating now` : 'Machines on the latest firmware'}
        />
      </div>

      <HealthCard health={s.health} reporting={s.reporting} onNavigate={onNavigate} />

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card>
            <SectionHeader
              title="Your machines"
              action={
                <Button variant="ghost" size="sm" onPress={() => onNavigate('machines')}>
                  View all
                </Button>
              }
            />
            {s.machines.length === 0 ? (
              <Text variant="caption" muted>
                No machines yet. Activate one of your licenses on a router to see it here.
              </Text>
            ) : (
              <>
                <ul className="m-0 list-none divide-y divide-border p-0">
                  {s.machines.slice(0, MACHINE_LIST_LIMIT).map((m) => (
                    <MachineRow key={m.id} machine={m} now={now} />
                  ))}
                </ul>
                {s.machines.length > MACHINE_LIST_LIMIT && (
                  <Text variant="caption" muted>
                    And {s.machines.length - MACHINE_LIST_LIMIT} more on the Machines page.
                  </Text>
                )}
              </>
            )}
          </Card>
        </div>

        <Card>
          <SectionHeader
            title="Licenses"
            action={
              <Button variant="ghost" size="sm" onPress={() => onNavigate('licenses')}>
                View all
              </Button>
            }
          />
          <dl className="m-0 flex flex-col gap-2">
            <LicenseFact label="Total" value={s.licenses.total} />
            <LicenseFact label="In use on a machine" value={s.licenses.used} />
            <LicenseFact label="Available to activate" value={s.licenses.available} />
            {s.licenses.inactive > 0 && <LicenseFact label="Suspended, expired or revoked" value={s.licenses.inactive} />}
            <LicenseFact label={`Expiring in ${EXPIRING_SOON_DAYS} days`} value={s.expiringSoon.length} />
          </dl>
          <div className="pt-4">
            <Button onPress={() => onNavigate('purchase-license')}>Buy a license</Button>
          </div>
        </Card>
      </div>

      <Card>
        <SectionHeader
          title="Recent license transfers"
          action={
            <Button variant="ghost" size="sm" onPress={() => onNavigate('license-transfer-logs')}>
              View all
            </Button>
          }
        />
        {!transfers || transfers.length === 0 ? (
          <Text variant="caption" muted>
            No transfers yet.
          </Text>
        ) : (
          <ul className="m-0 list-none divide-y divide-border p-0">
            {transfers.slice(0, TRANSFER_LIST_LIMIT).map((t) => {
              const incoming = t.toOwnerEmail === user.email
              return (
                <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="font-mono text-sm text-text-heading">{t.licenseKey}</span>
                    <span className="text-sm text-text">
                      {incoming ? `From ${t.fromOwnerEmail ?? 'ChromeFi'}` : `To ${t.toOwnerEmail ?? 'unassigned'}`}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={incoming ? 'success' : 'neutral'}>{incoming ? 'Received' : 'Sent'}</Badge>
                    <span className="text-sm text-text">{new Date(t.createdAt).toLocaleDateString()}</span>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </div>
  )
}
