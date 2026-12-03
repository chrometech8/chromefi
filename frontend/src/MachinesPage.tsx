import { useEffect, useState } from 'react'
import { Alert, Badge, Card, CopyableValue, Spinner, Table, Text, type TableColumn } from '@ds'
import { apiGet } from './api.ts'
import { FirmwareUpdateAlert, LatestVersionCell, MachineVersionCell } from './licenses/firmware.tsx'
import { memberLicenseStatus, type License } from './licenses/types.ts'

const columns: TableColumn<License>[] = [
  { key: 'deviceId', header: 'Device MAC', render: (l) => <span className="font-mono">{l.deviceId}</span> },
  { key: 'licenseKey', header: 'License Key', render: (l) => <CopyableValue value={l.licenseKey} label="Copy license key" /> },
  {
    key: 'status',
    header: 'Status',
    render: (l) => {
      const { label, tone } = memberLicenseStatus(l)
      return <Badge tone={tone}>{label}</Badge>
    },
  },
  {
    key: 'lastValidatedAt',
    header: 'Last Seen',
    render: (l) => (l.lastValidatedAt ? new Date(l.lastValidatedAt).toLocaleString() : 'Never'),
  },
  { key: 'machineVersion', header: 'Machine Version', render: (l) => <MachineVersionCell row={l} /> },
  { key: 'latestVersion', header: 'Latest Version', render: (l) => <LatestVersionCell row={l} /> },
]

export function MachinesPage() {
  const [licenses, setLicenses] = useState<License[] | undefined>()
  const [error, setError] = useState<string>()

  useEffect(() => {
    apiGet('/licenses/mine/')
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        setLicenses((await response.json()) as License[])
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
  }, [])

  const machines = licenses?.filter((l) => l.deviceId !== '')

  return (
    <div className="flex flex-col gap-6">
      <Text variant="display">Machines</Text>
      <Text variant="caption" muted>
        PisoWifi routers that have activated one of your licenses. To revoke or transfer one, use the Licensing page.
      </Text>

      {error && <Alert tone="danger">Could not load your machines ({error}).</Alert>}
      {!licenses && !error && <Spinner fullPage />}

      {machines && <FirmwareUpdateAlert rows={machines.filter((l) => l.status === 'active')} scope="mine" />}

      {machines && (
        <Card>
          <Table
            columns={columns}
            rows={machines}
            getRowKey={(l) => String(l.id)}
            emptyMessage="No machines have activated a license yet."
          />
        </Card>
      )}
    </div>
  )
}
