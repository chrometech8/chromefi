import { useEffect, useState } from 'react'
import { Alert, Card, CopyableValue, Spinner, Table, Text, type TableColumn } from '@ds'
import { apiGet } from '../api.ts'
import type { LicenseTransferLog } from './types.ts'

export function LicenseTransferLogsPage() {
  const [logs, setLogs] = useState<LicenseTransferLog[] | undefined>()
  const [error, setError] = useState<string>()

  useEffect(() => {
    apiGet('/licenses/transfer-logs/')
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        setLogs((await response.json()) as LicenseTransferLog[])
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
  }, [])

  const columns: TableColumn<LicenseTransferLog>[] = [
    { key: 'licenseKey', header: 'License Key', render: (log) => <CopyableValue value={log.licenseKey} label="Copy license key" /> },
    { key: 'fromOwnerEmail', header: 'From', render: (log) => log.fromOwnerEmail || '— unassigned —' },
    { key: 'toOwnerEmail', header: 'To', render: (log) => log.toOwnerEmail || '— unassigned —' },
    { key: 'performedByEmail', header: 'Performed By', render: (log) => log.performedByEmail || '—' },
    { key: 'note', header: 'Note', wrap: true, render: (log) => log.note || '—' },
    { key: 'createdAt', header: 'When', render: (log) => new Date(log.createdAt).toLocaleString() },
  ]

  return (
    <div className="flex flex-col gap-6">
      <Text variant="display">License Transfer Logs</Text>

      {error && <Alert tone="danger">Could not load transfer logs ({error}).</Alert>}
      {!logs && !error && <Spinner fullPage />}

      {logs && (
        <Card>
          <Table columns={columns} rows={logs} getRowKey={(log) => String(log.id)} emptyMessage="No transfers yet." />
        </Card>
      )}
    </div>
  )
}
