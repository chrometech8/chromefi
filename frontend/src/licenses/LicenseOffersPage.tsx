import { useEffect, useState } from 'react'
import { Alert, Badge, Button, Card, Spinner, Table, Text, TextField, type TableColumn } from '@ds'
import { apiDelete, apiGet, apiPatch, apiPost } from '../api.ts'
import type { LicenseOffer } from './types.ts'

type FormState = { name: string; description: string; pricePhp: string; durationDays: string }

const emptyForm: FormState = { name: '', description: '', pricePhp: '', durationDays: '' }

export function LicenseOffersPage() {
  const [offers, setOffers] = useState<LicenseOffer[] | undefined>()
  const [error, setError] = useState<string>()
  const [form, setForm] = useState<FormState>(emptyForm)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string>()

  function load() {
    apiGet('/licenses/offers/')
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        setOffers((await response.json()) as LicenseOffer[])
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
  }

  useEffect(load, [])

  async function handleCreate() {
    setSubmitting(true)
    setFormError(undefined)
    const response = await apiPost('/licenses/offers/', {
      name: form.name,
      description: form.description,
      price_php: form.pricePhp || '0',
      duration_days: form.durationDays ? Number(form.durationDays) : null,
    }).catch(() => null)
    setSubmitting(false)

    if (!response) {
      setFormError('Could not reach the server.')
      return
    }
    if (!response.ok) {
      setFormError('Check the fields and try again (the name may already be in use).')
      return
    }
    setForm(emptyForm)
    load()
  }

  async function handleToggleActive(offer: LicenseOffer) {
    const response = await apiPatch(`/licenses/offers/${offer.id}/`, { is_active: !offer.isActive }).catch(() => null)
    if (response?.ok) load()
  }

  async function handleDelete(offer: LicenseOffer) {
    const response = await apiDelete(`/licenses/offers/${offer.id}/`).catch(() => null)
    if (response?.ok || response?.status === 204) load()
  }

  const columns: TableColumn<LicenseOffer>[] = [
    { key: 'name', header: 'Name' },
    { key: 'description', header: 'Description', render: (o) => o.description || '—' },
    { key: 'pricePhp', header: 'Price', render: (o) => `₱${o.pricePhp}` },
    { key: 'durationDays', header: 'Duration', render: (o) => (o.durationDays ? `${o.durationDays} days` : 'Never expires') },
    { key: 'isActive', header: 'Status', render: (o) => <Badge tone={o.isActive ? 'success' : 'neutral'}>{o.isActive ? 'Active' : 'Inactive'}</Badge> },
    {
      key: 'actions',
      header: 'Actions',
      srOnly: true,
      render: (o) => (
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onPress={() => void handleToggleActive(o)}>
            {o.isActive ? 'Deactivate' : 'Activate'}
          </Button>
          <Button variant="danger" size="sm" onPress={() => void handleDelete(o)}>
            Delete
          </Button>
        </div>
      ),
    },
  ]

  return (
    <div className="flex flex-col gap-6">
      <Text variant="display">License Offers</Text>

      <Card padding="lg">
        <div className="flex flex-col gap-4">
          <Text variant="title">Add an offer</Text>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <TextField label="Name" value={form.name} onChange={(v) => setForm({ ...form, name: v })} hint="e.g. LITE, PRO" />
            <TextField label="Description" value={form.description} onChange={(v) => setForm({ ...form, description: v })} />
            <TextField label="Price (PHP)" value={form.pricePhp} onChange={(v) => setForm({ ...form, pricePhp: v })} />
            <TextField
              label="Duration (days)"
              value={form.durationDays}
              onChange={(v) => setForm({ ...form, durationDays: v })}
              hint="Blank = never expires"
            />
          </div>
          {formError && <Alert tone="danger">{formError}</Alert>}
          <div>
            <Button onPress={() => void handleCreate()} loading={submitting} disabled={!form.name}>
              Add offer
            </Button>
          </div>
        </div>
      </Card>

      {error && <Alert tone="danger">Could not load offers ({error}).</Alert>}
      {!offers && !error && <Spinner fullPage />}

      {offers && (
        <Card>
          <Table columns={columns} rows={offers} getRowKey={(o) => String(o.id)} emptyMessage="No offers yet." />
        </Card>
      )}
    </div>
  )
}
