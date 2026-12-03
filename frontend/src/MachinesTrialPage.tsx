import { useEffect, useState } from 'react'
import { Alert, Badge, Card, CopyableValue, Spinner, Table, Text, type TableColumn } from '@ds'
import { apiGet } from './api.ts'
import { LatestVersionCell, MachineVersionCell } from './licenses/firmware.tsx'
import type { DeviceTrialRecord } from './licenses/types.ts'

export function MachinesTrialPage() {
  const [records, setRecords] = useState<DeviceTrialRecord[] | undefined>()
  const [error, setError] = useState<string>()

  useEffect(() => {
    apiGet('/licenses/machines/trial/')
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        setRecords((await response.json()) as DeviceTrialRecord[])
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
  }, [])

  const columns: TableColumn<DeviceTrialRecord>[] = [
    { key: 'deviceMac', header: 'Device MAC', render: (r) => <span className="font-mono">{r.deviceMac}</span> },
    { key: 'machineVersion', header: 'Machine Version', render: (r) => <MachineVersionCell row={r} /> },
    { key: 'latestVersion', header: 'Latest Version', render: (r) => <LatestVersionCell row={r} /> },
    { key: 'trialStartedAt', header: 'Trial Started', render: (r) => new Date(r.trialStartedAt).toLocaleString() },
    { key: 'trialEndsAt', header: 'Trial Ends', render: (r) => new Date(r.trialEndsAt).toLocaleString() },
    {
      key: 'isExpired',
      header: 'Trial Status',
      render: (r) => <Badge tone={r.isExpired ? 'neutral' : 'success'}>{r.isExpired ? 'Ended' : 'Ongoing'}</Badge>,
    },
    {
      key: 'licenseKey',
      header: 'Converted To',
      render: (r) =>
        r.licenseKey ? (
          <div className="flex items-center gap-2">
            <CopyableValue value={r.licenseKey} label="Copy license key" />
            <Badge tone={r.licenseStatus === 'active' ? 'success' : 'warning'}>{r.licenseStatus}</Badge>
          </div>
        ) : (
          '—'
        ),
    },
  ]

  return (
    <div className="flex flex-col gap-6">
      <Text variant="display">Machines — Trial</Text>
      <Text variant="caption" muted>
        Every router that's ever reported a local trial start, system-wide -- the moment one gets flashed with WAN
        access, ChromeFi Manager records its MAC and trial start so the window can't be reset by a factory-reset
        reflash. "Converted To" shows the license it's since activated, if any.
      </Text>

      {error && <Alert tone="danger">Could not load trial records ({error}).</Alert>}
      {!records && !error && <Spinner fullPage />}

      {records && (
        <Card>
          <Table columns={columns} rows={records} getRowKey={(r) => String(r.id)} emptyMessage="No trial devices reported yet." />
        </Card>
      )}
    </div>
  )
}
