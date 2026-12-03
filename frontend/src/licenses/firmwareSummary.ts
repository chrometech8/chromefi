import type { FirmwareStatus } from './types.ts'

/** Machines that should update: behind the latest published version, or
 * too old to report a version at all (only firmware from the release that
 * added version reporting sends one). */
export function firmwareSummary(rows: FirmwareStatus[]) {
  return {
    behind: rows.filter((r) => r.updateAvailable === true).length,
    unknown: rows.filter((r) => r.updateAvailable === null).length,
    latest: rows.find((r) => r.latestFirmwareVersion)?.latestFirmwareVersion ?? '',
  }
}
