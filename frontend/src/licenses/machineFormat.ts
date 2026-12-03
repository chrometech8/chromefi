/** Display helpers for a machine's status report. */

/** 93784 -> "1d 2h 3m"; drops leading zero units, shows at most three. */
export function formatDuration(totalSecs: number): string {
  const secs = Math.max(0, Math.floor(totalSecs))
  const days = Math.floor(secs / 86400)
  const hours = Math.floor((secs % 86400) / 3600)
  const minutes = Math.floor((secs % 3600) / 60)
  if (days > 0) return `${days}d ${hours}h ${minutes}m`
  if (hours > 0) return `${hours}h ${minutes}m`
  if (minutes > 0) return `${minutes}m`
  return `${secs}s`
}

/** Kilobytes -> "61 MB" / "1.2 GB". */
export function formatKb(kb: number): string {
  if (kb >= 1024 * 1024) return `${(kb / (1024 * 1024)).toFixed(1)} GB`
  if (kb >= 1024) return `${Math.round(kb / 1024)} MB`
  return `${Math.round(kb)} KB`
}

/** "used of total (pct%)", or '' when either is missing. */
export function formatUsage(usedKb: number | undefined, totalKb: number | undefined): string {
  if (usedKb === undefined || totalKb === undefined || totalKb <= 0) return ''
  return `${formatKb(usedKb)} of ${formatKb(totalKb)} (${Math.round((usedKb / totalKb) * 100)}%)`
}

/** How long ago an ISO time was, coarse: "just now", "5 min ago", "3 h ago", "2 days ago". */
export function formatAgo(iso: string, now: number): string {
  const secs = Math.max(0, (now - new Date(iso).getTime()) / 1000)
  if (secs < 60) return 'just now'
  if (secs < 3600) return `${Math.floor(secs / 60)} min ago`
  if (secs < 86400) return `${Math.floor(secs / 3600)} h ago`
  const days = Math.floor(secs / 86400)
  return `${days} ${days === 1 ? 'day' : 'days'} ago`
}

/** When the router last booted: its report time minus its uptime then. */
export function lastBootAt(reportedAtIso: string, uptimeSecs: number): Date {
  return new Date(new Date(reportedAtIso).getTime() - uptimeSecs * 1000)
}

const WAN_PROTOCOLS: Record<string, string> = {
  dhcp: 'DHCP',
  static: 'Static IP',
  pppoe: 'PPPoE',
  dhcpv6: 'DHCPv6',
}

export function wanProtocolLabel(proto: string): string {
  return WAN_PROTOCOLS[proto] ?? proto.toUpperCase()
}
