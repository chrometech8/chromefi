import { useEffect, useState } from 'react'
import { Alert, Badge, Button, Card, CopyableValue, Spinner, Table, Text, type TableColumn } from '@ds'
import { apiGet, apiPost } from '../api.ts'
import type { TransferOffer, TransferOfferStatus } from './types.ts'

const statusTone: Record<TransferOfferStatus, 'neutral' | 'accent' | 'success' | 'danger' | 'warning'> = {
  pending: 'accent',
  accepted: 'success',
  declined: 'neutral',
}

export function MyTransferOffersPage() {
  const [offers, setOffers] = useState<TransferOffer[] | undefined>()
  const [error, setError] = useState<string>()
  const [busyId, setBusyId] = useState<number | null>(null)
  const [actionError, setActionError] = useState<string>()

  function load() {
    apiGet('/licenses/transfer-offers/mine/')
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        setOffers((await response.json()) as TransferOffer[])
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
  }

  useEffect(load, [])

  async function respond(offer: TransferOffer, action: 'accept' | 'decline') {
    setBusyId(offer.id)
    setActionError(undefined)
    const response = await apiPost(`/licenses/transfer-offers/${offer.id}/${action}/`).catch(() => null)
    setBusyId(null)
    if (!response?.ok) {
      setActionError('Could not respond to that offer. It may have already been handled.')
      return
    }
    load()
  }

  const columns: TableColumn<TransferOffer>[] = [
    { key: 'licenseKey', header: 'License Key', render: (o) => <CopyableValue value={o.licenseKey} label="Copy license key" /> },
    { key: 'fromOwnerEmail', header: 'From', render: (o) => o.fromOwnerEmail || '— unassigned —' },
    { key: 'note', header: 'Note', wrap: true, render: (o) => o.note || '—' },
    { key: 'status', header: 'Status', render: (o) => <Badge tone={statusTone[o.status]}>{o.status}</Badge> },
    { key: 'createdAt', header: 'Offered', render: (o) => new Date(o.createdAt).toLocaleString() },
    {
      key: 'actions',
      header: 'Actions',
      srOnly: true,
      render: (o) =>
        o.status === 'pending' ? (
          <div className="flex items-center justify-end gap-2">
            <Button size="sm" onPress={() => void respond(o, 'accept')} loading={busyId === o.id}>
              Accept
            </Button>
            <Button variant="secondary" size="sm" onPress={() => void respond(o, 'decline')} loading={busyId === o.id}>
              Decline
            </Button>
          </div>
        ) : null,
    },
  ]

  return (
    <div className="flex flex-col gap-6">
      <Text variant="display">License Offers</Text>
      <Text variant="caption" muted>
        Licenses other accounts have offered to transfer to you. Accepting one moves it into your License Keys list;
        declining leaves it with its current owner.
      </Text>

      {actionError && <Alert tone="danger">{actionError}</Alert>}
      {error && <Alert tone="danger">Could not load your offers ({error}).</Alert>}
      {!offers && !error && <Spinner fullPage />}

      {offers && (
        <Card>
          <Table columns={columns} rows={offers} getRowKey={(o) => String(o.id)} emptyMessage="No license offers yet." />
        </Card>
      )}
    </div>
  )
}
