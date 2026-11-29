import { useEffect, useState } from 'react'
import { Alert, Badge, Button, Card, CopyableValue, Spinner, Table, Text, type TableColumn } from '@ds'
import { apiGet, apiPost } from '../api.ts'
import { TransferPanel } from './TransferPanel.tsx'
import { memberLicenseStatus, type License } from './types.ts'

export function MyLicensesPage() {
  const [licenses, setLicenses] = useState<License[] | undefined>()
  const [error, setError] = useState<string>()
  const [busyId, setBusyId] = useState<number | null>(null)
  const [transferTarget, setTransferTarget] = useState<License | null>(null)

  function load() {
    apiGet('/licenses/mine/')
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        setLicenses((await response.json()) as License[])
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
  }

  useEffect(load, [])

  async function handleRevoke(license: License) {
    if (
      !window.confirm(
        'Revoke this machine? It will lose its license and fall back to its own trial period, if any is left.',
      )
    )
      return
    setBusyId(license.id)
    const response = await apiPost(`/licenses/${license.id}/revoke/`).catch(() => null)
    setBusyId(null)
    if (response?.ok) load()
  }

  const columns: TableColumn<License>[] = [
    { key: 'licenseKey', header: 'License Key', render: (l) => <CopyableValue value={l.licenseKey} label="Copy license key" /> },
    { key: 'deviceId', header: 'Device', render: (l) => <span className="font-mono">{l.deviceId || 'Not activated yet'}</span> },
    {
      key: 'status',
      header: 'Status',
      render: (l) => {
        const { label, tone } = memberLicenseStatus(l)
        return <Badge tone={tone}>{label}</Badge>
      },
    },
    { key: 'expiresAt', header: 'Expires', render: (l) => (l.expiresAt ? new Date(l.expiresAt).toLocaleDateString() : 'Never') },
    {
      key: 'lastValidatedAt',
      header: 'Last Validated',
      render: (l) => (l.lastValidatedAt ? new Date(l.lastValidatedAt).toLocaleString() : 'Never'),
    },
    {
      key: 'actions',
      header: 'Actions',
      srOnly: true,
      render: (l) => (
        <div className="flex items-center justify-end gap-2">
          <Button
            variant="secondary"
            size="sm"
            onPress={() => setTransferTarget(l)}
            disabled={l.status !== 'active' || l.hasPendingTransfer}
            title={
              l.hasPendingTransfer
                ? 'A transfer is already pending for this license.'
                : l.status !== 'active'
                  ? `This license is ${l.status} and can't be transferred. Ask an admin to set it back to active first.`
                  : undefined
            }
          >
            Transfer
          </Button>
          {l.deviceId !== '' && (
            <Button variant="danger" size="sm" onPress={() => void handleRevoke(l)} loading={busyId === l.id}>
              Revoke
            </Button>
          )}
        </div>
      ),
    },
  ]

  return (
    <div className="flex flex-col gap-6">
      <Text variant="display">Licensing</Text>
      <Text variant="caption" muted>
        Licenses assigned to your account. To get one, contact your ChromeFi reseller -- keys are generated and
        assigned by ChromeFi Manager admins. Revoke unbinds a machine so the license can be activated elsewhere;
        Transfer sends it to a different account, who must accept it under their own License Offers first.
      </Text>

      {transferTarget && (
        <TransferPanel
          license={transferTarget}
          onCancel={() => setTransferTarget(null)}
          onDone={() => {
            setTransferTarget(null)
            load()
          }}
        />
      )}

      {error && <Alert tone="danger">Could not load your licenses ({error}).</Alert>}
      {!licenses && !error && <Spinner fullPage />}

      {licenses && (
        <Card>
          <Table columns={columns} rows={licenses} getRowKey={(l) => String(l.id)} emptyMessage="No licenses assigned to your account yet." />
        </Card>
      )}
    </div>
  )
}
