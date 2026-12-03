import { Alert, Badge, Card, CopyableValue, Spinner, Table, Text, type TableColumn } from '@ds'
import { MachineAliasCell } from './licenses/alias.tsx'
import { FirmwareUpdateAlert, LatestVersionCell } from './licenses/firmware.tsx'
import { LastSeenCell, LicenseMachineVersionCell, MachineDetails } from './licenses/machine.tsx'
import { memberLicenseStatus, type License } from './licenses/types.ts'
import { useMachineList } from './licenses/useMachineList.ts'

export function MachinesPage() {
  const { licenses, error, replace } = useMachineList('/licenses/mine/')

  const columns: TableColumn<License>[] = [
    { key: 'alias', header: 'Alias', render: (l) => <MachineAliasCell license={l} onChange={replace} /> },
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
    { key: 'lastSeen', header: 'Last Seen', render: (l) => <LastSeenCell license={l} /> },
    {
      key: 'machineVersion',
      header: 'Machine Version',
      render: (l) => <LicenseMachineVersionCell license={l} onChange={replace} />,
    },
    { key: 'latestVersion', header: 'Latest Version', render: (l) => <LatestVersionCell row={l} /> },
  ]

  const machines = licenses?.filter((l) => l.deviceId !== '')

  return (
    <div className="flex flex-col gap-6">
      <Text variant="display">Machines</Text>
      <Text variant="caption" muted>
        PisoWifi routers that have activated one of your licenses. Click a machine for its status report. To revoke or
        transfer one, use the Licensing page.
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
            getRowLabel={(l) => l.alias || l.deviceId}
            renderExpanded={(l) => <MachineDetails license={l} />}
            emptyMessage="No machines have activated a license yet."
          />
        </Card>
      )}
    </div>
  )
}
