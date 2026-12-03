import { Alert, Badge } from '@ds'
import { firmwareSummary } from './firmwareSummary.ts'
import type { FirmwareStatus } from './types.ts'

/** "Machine Version" cell: the version the router runs, and whether it's current. */
export function MachineVersionCell({ row }: { row: FirmwareStatus }) {
  return (
    <div className="flex flex-col items-start gap-1">
      {row.firmwareVersion ? (
        <span className="font-mono">v{row.firmwareVersion}</span>
      ) : (
        <span className="opacity-70">Not reported</span>
      )}
      {row.updateAvailable === false ? (
        <Badge tone="success">Up to date</Badge>
      ) : (
        <Badge tone="warning">Update recommended</Badge>
      )}
    </div>
  )
}

/** "Latest Version" cell: the newest published router firmware. */
export function LatestVersionCell({ row }: { row: FirmwareStatus }) {
  if (!row.latestFirmwareVersion) return <span className="opacity-70">None published</span>
  return <span className="font-mono">v{row.latestFirmwareVersion}</span>
}

const HOW_TO_UPDATE =
  'To update: press Update now next to the machine, or on the router’s admin page (http://10.0.0.1/admin/) open System → Firmware Update, press Check for Updates, then Update to the new version. Update now appears once a machine runs firmware that supports it, so older machines need that one update from the router’s admin page first. The router restarts, so update when few customers are online.'

/** Banner above a machine list or dashboard; nothing when all are current. */
export function FirmwareUpdateAlert({ rows, scope }: { rows: FirmwareStatus[]; scope: 'mine' | 'fleet' }) {
  const { behind, unknown, latest } = firmwareSummary(rows)
  if (behind + unknown === 0 || !latest) return null
  const total = behind + unknown
  const whose = scope === 'mine' ? 'of your machines' : 'machines'
  return (
    <Alert tone="warning">
      <div className="flex flex-col gap-1">
        <span className="font-medium">
          {total} {whose} {total === 1 ? 'needs' : 'need'} a firmware update. The latest is v{latest}.
        </span>
        {unknown > 0 && (
          <span>
            {unknown === 1 ? '1 machine runs' : `${unknown} machines run`} firmware too old to report its version, so
            it shows as “Not reported” until it’s updated.
          </span>
        )}
        <span>{HOW_TO_UPDATE}</span>
      </div>
    </Alert>
  )
}
