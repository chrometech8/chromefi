import { Alert, Badge, Card, CopyableValue, Spinner, Table, Text, type TableColumn } from '@ds'
import { MachineAliasCell } from './licenses/alias.tsx'
import { FirmwareUpdateAlert, LatestVersionCell } from './licenses/firmware.tsx'
import { LastSeenCell, LicenseMachineVersionCell, MachineDetails } from './licenses/machine.tsx'
import type { License } from './licenses/types.ts'
import { useMachineList } from './licenses/useMachineList.ts'

export function MachinesActivePage() {
  const { licenses, error, replace } = useMachineList('/licenses/machines/active/')

  const columns: TableColumn<License>[] = [
    { key: 'alias', header: 'Alias', render: (l) => <MachineAliasCell license={l} onChange={replace} /> },
    { key: 'deviceId', header: 'Device MAC', render: (l) => <span className="font-mono">{l.deviceId}</span> },
    {
      key: 'machineVersion',
      header: 'Machine Version',
      render: (l) => <LicenseMachineVersionCell license={l} onChange={replace} />,
    },
    { key: 'latestVersion', header: 'Latest Version', render: (l) => <LatestVersionCell row={l} /> },
    {
      key: 'ownerEmail',
      header: 'Owner',
      render: (l) => (l.ownerEmail ? (l.ownerName ? `${l.ownerName} <${l.ownerEmail}>` : l.ownerEmail) : '— unassigned —'),
    },
    { key: 'licenseKey', header: 'License Key', render: (l) => <CopyableValue value={l.licenseKey} label="Copy license key" /> },
    { key: 'plan', header: 'Plan', render: (l) => l.plan || '—' },
    { key: 'issuedAt', header: 'Issued', render: (l) => new Date(l.issuedAt).toLocaleDateString() },
    { key: 'expiresAt', header: 'Expires', render: (l) => (l.expiresAt ? new Date(l.expiresAt).toLocaleDateString() : 'Never') },
    { key: 'lastSeen', header: 'Last Seen', render: (l) => <LastSeenCell license={l} /> },
    { key: 'status', header: 'Status', render: () => <Badge tone="success">active</Badge> },
  ]

  return (
    <div className="flex flex-col gap-6">
      <Text variant="display">Machines — Active</Text>
      <Text variant="caption" muted>
        Every PisoWifi router on an active license, system-wide -- not just your own. To change a license's status or
        owner, use License Keys.
      </Text>

      {error && <Alert tone="danger">Could not load machines ({error}).</Alert>}
      {!licenses && !error && <Spinner fullPage />}

      {licenses && <FirmwareUpdateAlert rows={licenses} scope="fleet" />}

      {licenses && (
        <Card>
          <Table
            columns={columns}
            rows={licenses}
            getRowKey={(l) => String(l.id)}
            getRowLabel={(l) => l.alias || l.deviceId}
            renderExpanded={(l) => <MachineDetails license={l} />}
            emptyMessage="No active machines yet."
          />
        </Card>
      )}
    </div>
  )
}
