import { useState, type ReactNode } from 'react'
import { Badge, Button, Text } from '@ds'
import { apiDelete, apiPost } from '../api.ts'
import {
  formatAgo,
  formatDuration,
  formatUsage,
  lastBootAt,
  wanProtocolLabel,
} from './machineFormat.ts'
import type { License, MachineIssue } from './types.ts'
import { CoinslotSecretValue, RouterPasswordValue } from './routerPassword.tsx'
import { useNow } from './useNow.ts'

async function sendUpdateRequest(license: License, method: 'POST' | 'DELETE'): Promise<License> {
  const path = `/licenses/${license.id}/firmware-update/`
  const response = await (method === 'POST' ? apiPost(path) : apiDelete(path))
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = body && typeof body === 'object' && 'detail' in body ? String(body.detail) : ''
    throw new Error(detail || `HTTP ${response.status}`)
  }
  return body as License
}

type LicenseCellProps = {
  license: License
  /** Called with the server's updated row after Update now / Cancel. */
  onChange: (license: License) => void
}

/**
 * "Machine Version" cell for a licensed machine: the version it runs, its
 * status, and -- for routers whose firmware sends heartbeats -- an
 * "Update now" that the router carries out on its next heartbeat.
 */
export function LicenseMachineVersionCell({ license, onChange }: LicenseCellProps) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const { remoteUpdate } = license

  async function send(method: 'POST' | 'DELETE') {
    setBusy(true)
    setError(undefined)
    try {
      onChange(await sendUpdateRequest(license, method))
      setConfirming(false)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  let status: ReactNode
  if (remoteUpdate.state === 'sent') {
    status = <Badge tone="accent">Updating to v{remoteUpdate.targetVersion}…</Badge>
  } else if (remoteUpdate.state === 'requested') {
    status = (
      <>
        <Badge tone="accent">Update queued</Badge>
        <Button variant="ghost" size="sm" loading={busy} onPress={() => void send('DELETE')}>
          Cancel
        </Button>
      </>
    )
  } else if (license.updateAvailable === false) {
    status = <Badge tone="success">Up to date</Badge>
  } else {
    status = (
      <>
        <Badge tone="warning">Update recommended</Badge>
        {remoteUpdate.supported && license.updateAvailable && !confirming && (
          <Button variant="secondary" size="sm" onPress={() => setConfirming(true)}>
            Update now
          </Button>
        )}
      </>
    )
  }

  return (
    <div className="flex min-w-0 flex-col items-start gap-1 whitespace-normal">
      {license.firmwareVersion ? (
        <span className="font-mono">v{license.firmwareVersion}</span>
      ) : (
        <span className="opacity-70">Not reported</span>
      )}
      <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap sm:whitespace-nowrap">{status}</div>

      {remoteUpdate.state === 'requested' && (
        <span className="text-sm text-text">
          {license.online ? 'Starts within 2 minutes.' : 'Starts when the machine is back online.'}
        </span>
      )}
      {remoteUpdate.state === 'sent' && (
        <span className="text-sm text-text">The router restarts during the update.</span>
      )}
      {remoteUpdate.state === 'idle' && remoteUpdate.error && license.updateAvailable && (
        <span className="max-w-[280px] text-sm text-danger">Last update failed: {remoteUpdate.error}</span>
      )}

      {confirming && (
        <div className="flex max-w-[280px] flex-col gap-2 rounded-md border border-border bg-bg p-3">
          <span className="text-sm text-text-heading">
            Update to v{license.latestFirmwareVersion}? The router restarts and customers are offline for about 3
            minutes; their remaining time is kept.
          </span>
          <div className="flex gap-2">
            <Button size="sm" loading={busy} onPress={() => void send('POST')}>
              Update
            </Button>
            <Button variant="ghost" size="sm" disabled={busy} onPress={() => setConfirming(false)}>
              Not now
            </Button>
          </div>
        </div>
      )}
      {error && <span className="max-w-[280px] text-sm text-danger">{error}</span>}
    </div>
  )
}

/** Latest of the router's heartbeat and its license check, as a Date ISO string. */
function lastContact(license: License): string | null {
  const times = [license.lastHeartbeatAt, license.lastValidatedAt].filter((t): t is string => t !== null)
  if (times.length === 0) return null
  return times.reduce((a, b) => (new Date(a) > new Date(b) ? a : b))
}

/** "Last Seen" cell: when the router was last heard from, plus Online/Offline
 * for routers that send heartbeats (older ones only check in every 6 hours). */
export function LastSeenCell({ license }: { license: License }) {
  const seen = lastContact(license)
  return (
    <div className="flex flex-col items-start gap-1">
      {seen ? (
        <span className="flex flex-col">
          <span>{new Date(seen).toLocaleDateString()}</span>
          <span>{new Date(seen).toLocaleTimeString()}</span>
        </span>
      ) : (
        'Never'
      )}
      {license.remoteUpdate.supported &&
        (license.online ? <Badge tone="success">Online</Badge> : <Badge tone="danger">Offline</Badge>)}
    </div>
  )
}

function Fact({ label, value, note }: { label: string; value: ReactNode; note?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-sm text-text">{label}</dt>
      <dd className="m-0 text-md text-text-heading">{value}</dd>
      {note && <dd className="m-0 text-sm text-text">{note}</dd>}
    </div>
  )
}

/** One health problem: severity badge, what it is, what to do. */
export function MachineIssueItem({ issue, machine }: { issue: MachineIssue; machine?: string }) {
  return (
    <li className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:gap-3">
      <span className="shrink-0 sm:w-[5rem]">
        <Badge tone={issue.severity === 'critical' ? 'danger' : 'warning'}>
          {issue.severity === 'critical' ? 'Critical' : 'Warning'}
        </Badge>
      </span>
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-md text-text-heading">
          {issue.title}
          {machine && <span className="font-mono text-sm text-text"> · {machine}</span>}
        </span>
        <span className="text-sm text-text">{issue.detail}</span>
      </div>
    </li>
  )
}

/** Expanded row on the Machines pages: the router's latest status report. */
export function MachineDetails({ license }: { license: License }) {
  const now = useNow()
  const status = license.deviceStatus
  const reportedAt = license.lastHeartbeatAt

  if (!status || !reportedAt) {
    return (
      <div className="flex flex-col gap-1">
        <Text variant="title">Status report</Text>
        <Text variant="caption" muted>
          This machine's firmware doesn't send status reports yet. Uptime, reboots, connected customers and the rest
          show up here after it's updated to the latest firmware.
        </Text>
      </div>
    )
  }

  const unknown = <span className="opacity-70">Unknown</span>
  const memUsed =
    status.memTotalKb !== undefined && status.memAvailableKb !== undefined
      ? formatUsage(status.memTotalKb - status.memAvailableKb, status.memTotalKb)
      : ''
  const storage = formatUsage(status.storageUsedKb, status.storageTotalKb)
  // Offline, the live readings (customers, links, load...) are a day-old
  // snapshot, not the machine's state: show them as "No live data" with the
  // last reported value under it, so nothing reads as Connected/Running.
  const offline = !license.online
  const noLiveData = <span className="opacity-70">No live data</span>
  const live = (value: ReactNode, lastReport: string | undefined, note?: string) =>
    offline
      ? { value: noLiveData, note: lastReport ? `Last report: ${lastReport}` : undefined }
      : { value, note }
  const wan =
    status.wanUp === undefined ? (
      unknown
    ) : status.wanUp ? (
      <Badge tone="success">Connected</Badge>
    ) : (
      <Badge tone="danger">Down</Badge>
    )
  const wanNote = status.wanUp
    ? [
        status.wanProto && wanProtocolLabel(status.wanProto),
        status.wanIp,
        status.wanUptimeSecs !== undefined && `up ${formatDuration(status.wanUptimeSecs)}`,
      ]
        .filter(Boolean)
        .join(' · ')
    : undefined
  const wanLast = status.wanUp === undefined ? undefined : status.wanUp ? 'Connected' : 'Down'
  const coinslotLast =
    status.coinslotOnline === undefined ? undefined : status.coinslotOnline ? 'Connected' : 'Not detected'
  const portalLast = status.portalOk === undefined ? undefined : status.portalOk ? 'Running' : 'Not running'
  const count = (n: number | undefined) => (n === undefined ? undefined : String(n))
  const cpuText =
    status.cpuPct !== undefined
      ? `${status.cpuPct}% busy`
      : status.load1m !== undefined
        ? status.load1m.toFixed(2)
        : undefined

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Text variant="title">Status report</Text>
        {license.online ? <Badge tone="success">Online</Badge> : <Badge tone="danger">Offline</Badge>}
        <Text variant="caption" muted>
          {license.online ? 'Updated' : 'Last report'} {formatAgo(reportedAt, now)} ·{' '}
          {new Date(reportedAt).toLocaleString()}
        </Text>
      </div>
      {!license.online && (
        <Text variant="caption" muted>
          The machine hasn't checked in for a while: it may be powered off or without internet. Live readings are
          unknown until it reports again; under each is what it last reported.
        </Text>
      )}
      {license.online && license.issues.length > 0 && (
        <ul aria-label="Health issues" className="m-0 list-none divide-y divide-border p-0">
          {license.issues.map((issue) => (
            <MachineIssueItem key={issue.code} issue={issue} />
          ))}
        </ul>
      )}

      <dl className="m-0 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Fact
          label="Uptime"
          {...live(
            status.uptimeSecs !== undefined ? formatDuration(status.uptimeSecs) : unknown,
            status.uptimeSecs !== undefined ? `up ${formatDuration(status.uptimeSecs)}` : undefined,
          )}
        />
        <Fact
          label="Last reboot"
          value={
            status.uptimeSecs !== undefined
              ? lastBootAt(reportedAt, status.uptimeSecs).toLocaleString()
              : unknown
          }
        />
        <Fact
          label="Customers online"
          {...live(status.activeSessions ?? unknown, count(status.activeSessions), 'Paid sessions with time left')}
        />
        <Fact
          label="Wi-Fi devices connected"
          {...live(status.wifiClients ?? unknown, count(status.wifiClients))}
        />

        <Fact
          label="Internet (WAN)"
          {...live(wan, wanLast && [wanLast, wanNote].filter(Boolean).join(' · '), wanNote || undefined)}
        />
        <Fact
          label="Coinslot"
          {...live(
            status.coinslotOnline === undefined ? (
              unknown
            ) : status.coinslotOnline ? (
              <Badge tone="success">Connected</Badge>
            ) : (
              <Badge tone="warning">Not detected</Badge>
            ),
            coinslotLast,
          )}
        />
        <Fact
          label="Captive portal"
          {...live(
            status.portalOk === undefined ? (
              unknown
            ) : status.portalOk ? (
              <Badge tone="success">Running</Badge>
            ) : (
              <Badge tone="danger">Not running</Badge>
            ),
            portalLast,
          )}
        />
        <Fact
          label="Firmware"
          value={license.firmwareVersion ? <span className="font-mono">v{license.firmwareVersion}</span> : unknown}
        />

        <Fact
          label="CPU"
          {...live(
            cpuText ?? unknown,
            cpuText,
            status.cpuPct !== undefined && status.load1m !== undefined
              ? `Load ${status.load1m.toFixed(2)} (1 min)`
              : status.cpuPct === undefined
                ? 'Load (1 min)'
                : undefined,
          )}
        />
        <Fact label="Memory used" {...live(memUsed || unknown, memUsed || undefined)} />
        <Fact label="Storage used" value={storage || unknown} />
        {status.dhcpPoolSize !== undefined && status.dhcpLeases !== undefined && (
          <Fact
            label="Wi-Fi addresses in use"
            {...live(
              `${status.dhcpLeases} of ${status.dhcpPoolSize}`,
              `${status.dhcpLeases} of ${status.dhcpPoolSize}`,
              "New devices can't join once all are used",
            )}
          />
        )}
        {status.tempC !== undefined && (
          <Fact label="Temperature" {...live(`${status.tempC} °C`, `${status.tempC} °C`)} />
        )}
        <Fact
          label="Last license check"
          value={license.lastValidatedAt ? new Date(license.lastValidatedAt).toLocaleString() : 'Never'}
        />
        <Fact
          label="Router admin password"
          value={<RouterPasswordValue license={license} />}
          note={
            license.routerPasswordSavedAt
              ? `Saved ${new Date(license.routerPasswordSavedAt).toLocaleString()}`
              : "Saved here the next time it's changed on the router"
          }
        />
        <Fact
          label="Coinslot shared secret"
          value={<CoinslotSecretValue license={license} />}
          note={
            license.coinslotSecretSavedAt
              ? `Saved ${new Date(license.coinslotSecretSavedAt).toLocaleString()}`
              : 'Sent by the router once its firmware is updated'
          }
        />
      </dl>
    </div>
  )
}
