import { useEffect, useState } from 'react'
import { Alert, Badge, Button, Card, CopyableValue, Spinner, Table, Text, type TableColumn } from '@ds'
import { apiDelete, apiGet, apiPatch, apiPost } from '../api.ts'
import { BulkTransferPanel } from './BulkTransferPanel.tsx'
import { TransferPanel } from './TransferPanel.tsx'
import { formatDateTimePHT, LICENSE_STATUSES, type License, type LicenseStatus } from './types.ts'

const statusTone: Record<LicenseStatus, 'neutral' | 'accent' | 'success' | 'danger' | 'warning'> = {
  active: 'success',
  suspended: 'warning',
  expired: 'neutral',
  revoked: 'danger',
}

export function LicensesPage() {
  const [licenses, setLicenses] = useState<License[] | undefined>()
  const [error, setError] = useState<string>()
  const [count, setCount] = useState('1')
  const [generating, setGenerating] = useState(false)
  const [generateError, setGenerateError] = useState<string>()
  const [busyId, setBusyId] = useState<number | null>(null)
  const [transferTarget, setTransferTarget] = useState<License | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set())
  const [bulkTransferring, setBulkTransferring] = useState(false)

  function load() {
    apiGet('/licenses/')
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        setLicenses((await response.json()) as License[])
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
  }

  useEffect(load, [])

  async function handleGenerate() {
    const parsed = Number(count)
    if (!Number.isInteger(parsed) || parsed < 1) return
    setGenerating(true)
    setGenerateError(undefined)
    const response = await apiPost('/licenses/', { count: parsed }).catch(() => null)
    setGenerating(false)
    if (!response) {
      setGenerateError('Could not reach the server.')
      return
    }
    if (!response.ok) {
      setGenerateError('Enter a number between 1 and 100.')
      return
    }
    setCount('1')
    load()
  }

  async function handleStatusChange(license: License, status: LicenseStatus) {
    setBusyId(license.id)
    const response = await apiPatch(`/licenses/${license.id}/`, { status }).catch(() => null)
    setBusyId(null)
    if (response?.ok) load()
  }

  async function handleDelete(license: License) {
    setBusyId(license.id)
    const response = await apiDelete(`/licenses/${license.id}/`).catch(() => null)
    setBusyId(null)
    if (response?.ok || response?.status === 204) load()
  }

  // Same eligibility as the single Transfer button below -- a license that
  // can't be transferred one at a time can't be bulk-transferred either.
  function isSelectable(l: License) {
    return l.status === 'active' && !l.hasPendingTransfer
  }

  function toggleSelected(id: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const selectedLicenses = (licenses ?? []).filter((l) => selectedIds.has(l.id))
  const selectableLicenses = (licenses ?? []).filter(isSelectable)
  const allSelectableSelected =
    selectableLicenses.length > 0 && selectableLicenses.every((l) => selectedIds.has(l.id))

  const columns: TableColumn<License>[] = [
    {
      key: 'select',
      header: 'Select',
      srOnly: true,
      render: (l) => (
        <input
          type="checkbox"
          checked={selectedIds.has(l.id)}
          disabled={!isSelectable(l)}
          onChange={() => toggleSelected(l.id)}
          title={
            l.hasPendingTransfer
              ? 'A transfer is already pending for this license.'
              : l.status !== 'active'
                ? `This license is ${l.status} and can't be transferred. Set it back to active first.`
                : undefined
          }
          className="h-4 w-4"
        />
      ),
    },
    {
      key: 'ownerEmail',
      header: 'Owner',
      render: (l) => (l.ownerEmail ? (l.ownerName ? `${l.ownerName} <${l.ownerEmail}>` : l.ownerEmail) : '— unassigned —'),
    },
    { key: 'deviceId', header: 'Device ID', render: (l) => <span className="font-mono">{l.deviceId || '—'}</span> },
    { key: 'licenseKey', header: 'License Key', render: (l) => <CopyableValue value={l.licenseKey} label="Copy license key" /> },
    { key: 'issuedAt', header: 'Generated', render: (l) => formatDateTimePHT(l.issuedAt) },
    {
      key: 'status',
      header: 'Status',
      render: (l) =>
        l.hasPendingTransfer ? (
          <Badge tone="accent">pending transfer</Badge>
        ) : (
          <Badge tone={statusTone[l.status]}>{l.status}</Badge>
        ),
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
          <select
            value={l.status}
            onChange={(event) => void handleStatusChange(l, event.target.value as LicenseStatus)}
            disabled={busyId === l.id}
            className="rounded-md border border-border bg-bg px-2 py-1 text-sm text-text-heading outline-none focus:border-accent"
          >
            {LICENSE_STATUSES.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>
          <Button
            variant="secondary"
            size="sm"
            onPress={() => setTransferTarget(l)}
            disabled={l.status !== 'active' || l.hasPendingTransfer}
            title={
              l.hasPendingTransfer
                ? 'A transfer is already pending for this license.'
                : l.status !== 'active'
                  ? `This license is ${l.status} and can't be transferred. Set it back to active first.`
                  : undefined
            }
          >
            Transfer
          </Button>
          <Button variant="danger" size="sm" onPress={() => void handleDelete(l)} loading={busyId === l.id}>
            Delete
          </Button>
        </div>
      ),
    },
  ]

  return (
    <div className="flex flex-col gap-6">
      <Text variant="display">License Keys</Text>

      <Card padding="lg">
        <div className="flex flex-col gap-4">
          <Text variant="title">Generate license keys</Text>
          <Text variant="caption" muted>
            Keys are generated blank -- send one to a customer's account afterwards with Transfer, below (they'll
            need to accept it under their own Licensing &gt; License Offers before it's theirs).
          </Text>
          <div className="flex items-end gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="generate-count" className="text-sm font-medium text-text-heading">
                How many?
              </label>
              <input
                id="generate-count"
                type="number"
                min={1}
                max={100}
                value={count}
                onChange={(event) => setCount(event.target.value)}
                className="w-32 rounded-md border border-border bg-bg px-3 py-2 text-md text-text-heading outline-none focus:border-accent"
              />
            </div>
            <Button onPress={() => void handleGenerate()} loading={generating}>
              Generate
            </Button>
          </div>
          {generateError && <Alert tone="danger">{generateError}</Alert>}
        </div>
      </Card>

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

      {bulkTransferring && selectedLicenses.length > 0 && (
        <BulkTransferPanel
          licenses={selectedLicenses}
          onCancel={() => setBulkTransferring(false)}
          onDone={() => {
            setBulkTransferring(false)
            setSelectedIds(new Set())
            load()
          }}
        />
      )}

      {error && <Alert tone="danger">Could not load licenses ({error}).</Alert>}
      {!licenses && !error && <Spinner fullPage />}

      {licenses && (
        <Card>
          <div className="flex items-center justify-between gap-3 border-b border-border px-6 py-3">
            <label className="flex items-center gap-2 text-sm text-text-heading">
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={allSelectableSelected}
                disabled={selectableLicenses.length === 0}
                onChange={() =>
                  setSelectedIds(allSelectableSelected ? new Set() : new Set(selectableLicenses.map((l) => l.id)))
                }
              />
              Select all transferable
            </label>
            <div className="flex items-center gap-3">
              {selectedIds.size > 0 && (
                <Text variant="caption" muted>
                  {selectedIds.size} selected
                </Text>
              )}
              <Button
                variant="secondary"
                size="sm"
                disabled={selectedIds.size === 0}
                onPress={() => setBulkTransferring(true)}
              >
                Bulk Transfer
              </Button>
            </div>
          </div>
          <Table columns={columns} rows={licenses} getRowKey={(l) => String(l.id)} emptyMessage="No licenses yet." />
        </Card>
      )}
    </div>
  )
}
