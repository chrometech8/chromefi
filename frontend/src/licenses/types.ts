export const LICENSE_STATUSES = ['active', 'suspended', 'expired', 'revoked'] as const

export type LicenseStatus = (typeof LICENSE_STATUSES)[number]

export type License = {
  id: number
  licenseKey: string
  ownerEmail: string | null
  ownerName: string | null
  deviceId: string
  /** The owner's name for the machine; "" when none. Synced with the router. */
  alias: string
  /** When the router last sent its admin page password; null if it never has. The password itself is only read through RouterPasswordValue. */
  routerPasswordSavedAt: string | null
  /** When the router last sent its ESP32 coinslot shared secret; null if it never has. Read only through CoinslotSecretValue. */
  coinslotSecretSavedAt: string | null
  plan: string
  status: LicenseStatus
  hasPendingTransfer: boolean
  issuedAt: string
  expiresAt: string | null
  lastValidatedAt: string | null
  notes: string
} & FirmwareStatus &
  MachineHeartbeat

/** The router's last status report (backend serializers.DeviceStatusSerializer).
 * Any field can be missing, e.g. no WAN details while it's offline. */
export type DeviceStatus = {
  uptimeSecs?: number
  load1m?: number
  memTotalKb?: number
  memAvailableKb?: number
  storageTotalKb?: number
  storageUsedKb?: number
  wifiClients?: number
  activeSessions?: number
  wanUp?: boolean
  wanProto?: string
  wanIp?: string
  wanUptimeSecs?: number
  coinslotOnline?: boolean
  portalOk?: boolean
  /** Firmware 1.0.22+: */
  cpuPct?: number
  cpuCount?: number
  oomKills?: number
  dhcpLeases?: number
  dhcpPoolSize?: number
  wanCarrier?: boolean
  firewallOk?: boolean
  guardOk?: boolean
  dnsOk?: boolean
  /** Only on hardware with a temperature sensor. */
  tempC?: number
}

export const MACHINE_ISSUE_SEVERITIES = ['critical', 'warning'] as const

export type MachineIssueSeverity = (typeof MACHINE_ISSUE_SEVERITIES)[number]

/** A health problem found in the machine's last report (backend
 * licenses.services.machine_issues), critical first. */
export type MachineIssue = {
  code: string
  severity: MachineIssueSeverity
  title: string
  detail: string
}

export const REMOTE_UPDATE_STATES = ['idle', 'requested', 'sent'] as const

export type RemoteUpdateState = (typeof REMOTE_UPDATE_STATES)[number]

export type RemoteUpdate = {
  /** The router sends heartbeats, so it can take an "Update now". */
  supported: boolean
  /** requested: waiting for the router's next heartbeat; sent: it's updating. */
  state: RemoteUpdateState
  targetVersion: string
  requestedAt: string | null
  /** Why the last remote update failed; '' if it didn't. */
  error: string
}

/** Fields fed by the router's heartbeat (every 2 minutes, newer firmware only). */
export type MachineHeartbeat = {
  lastHeartbeatAt: string | null
  online: boolean
  issues: MachineIssue[]
  deviceStatus: DeviceStatus | null
  remoteUpdate: RemoteUpdate
}

/** The router's reported firmware against the latest published router
 * image (backend licenses.services.firmware_update_available). */
export type FirmwareStatus = {
  /** '' until the router runs firmware new enough to report it. */
  firmwareVersion: string
  /** '' when no router image is published. */
  latestFirmwareVersion: string
  /** null = version not reported (older firmware). */
  updateAvailable: boolean | null
}

/** Date+time in Philippine time regardless of the viewer's own system
 * timezone -- matches the PHT timestamp style the backend's own alert
 * emails already use (alerts.services.format_alert_timestamp), since
 * this app's actual audience reads these as PHT either way. */
export function formatDateTimePHT(iso: string): string {
  const formatted = new Date(iso).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
  return `${formatted} PHT`
}

export type LicenseOffer = {
  id: number
  name: string
  description: string
  pricePhp: string
  durationDays: number | null
  isActive: boolean
}

export type LicenseTransferLog = {
  id: number
  licenseId: number
  licenseKey: string
  fromOwnerEmail: string | null
  toOwnerEmail: string | null
  performedByEmail: string
  note: string
  createdAt: string
}

export type UserSearchResult = { id: number; email: string; name: string }

/** One row per PisoWifi router that's ever reported a local trial start --
 * system-wide, admin-only (see backend licenses.models.DeviceTrialRecord).
 * licenseKey/licenseStatus are only set once that same MAC has since
 * activated a real license. */
export type DeviceTrialRecord = {
  id: number
  deviceMac: string
  trialStartedAt: string
  trialEndsAt: string
  isExpired: boolean
  firstSeenAt: string
  licenseKey: string | null
  licenseStatus: LicenseStatus | null
} & FirmwareStatus

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'danger' | 'warning'

const RAW_STATUS_TONE: Record<LicenseStatus, BadgeTone> = {
  active: 'success',
  suspended: 'warning',
  expired: 'neutral',
  revoked: 'danger',
}

/** The member-facing reading of a license's status: "has anyone actually
 * activated this on a machine yet", not the raw admin-managed lifecycle
 * status. A non-"active" status (suspended/expired/revoked) is still shown
 * as-is -- that's a real problem the member needs to see, not a simple
 * available/used state. Used everywhere a member sees a license's status
 * (License Keys, Machines, the Dashboard's stat counts) so the same
 * license never reads differently in two different places. */
export function memberLicenseStatus(license: Pick<License, 'status' | 'deviceId' | 'hasPendingTransfer'>): {
  label: string
  tone: BadgeTone
} {
  if (license.hasPendingTransfer) return { label: 'pending transfer', tone: 'accent' }
  if (license.status !== 'active') return { label: license.status, tone: RAW_STATUS_TONE[license.status] }
  return license.deviceId === '' ? { label: 'Available', tone: 'accent' } : { label: 'Used', tone: 'success' }
}

export const TRANSFER_OFFER_STATUSES = ['pending', 'accepted', 'declined'] as const

export type TransferOfferStatus = (typeof TRANSFER_OFFER_STATUSES)[number]

export type TransferOffer = {
  id: number
  licenseId: number
  licenseKey: string
  fromOwnerEmail: string | null
  note: string
  status: TransferOfferStatus
  createdAt: string
  respondedAt: string | null
}
