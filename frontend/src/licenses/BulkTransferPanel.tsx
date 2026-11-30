import { useEffect, useState } from 'react'
import { Alert, Badge, Button, Card, Text } from '@ds'
import { apiGet, apiPost } from '../api.ts'
import type { License, UserSearchResult } from './types.ts'

const SEARCH_DEBOUNCE_MS = 300

type BulkTransferResult = {
  transferred: License[]
  failed: { license_id: number; license_key: string | null; reason: string }[]
}

const FAILURE_REASON_LABEL: Record<string, string> = {
  not_found: 'no longer exists',
  same_owner: 'already belongs to that account',
  suspended: 'suspended',
  expired: 'expired',
  revoked: 'revoked',
}

/** Admin-only bulk variant of TransferPanel: reassigns every selected
 * license to one target account immediately (no accept step -- see
 * licenses.services.bulk_transfer_licenses on the backend for why), then
 * shows per-license results since a large selection can partially fail
 * (a stale id, one that's suspended, one already owned by the target). */
export function BulkTransferPanel({
  licenses,
  onDone,
  onCancel,
}: {
  licenses: License[]
  onDone: () => void
  onCancel: () => void
}) {
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [results, setResults] = useState<UserSearchResult[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [searching, setSearching] = useState(false)
  const [selectedId, setSelectedId] = useState('')
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string>()
  const [result, setResult] = useState<BulkTransferResult>()

  useEffect(() => {
    const timer = setTimeout(() => {
      apiGet(`/accounts/search/?q=${encodeURIComponent(query)}&page=${page}`)
        .then(async (response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const data = (await response.json()) as { results: UserSearchResult[]; hasMore: boolean }
          setResults(data.results)
          setHasMore(data.hasMore)
        })
        .catch(() => {
          setResults([])
          setHasMore(false)
        })
        .finally(() => setSearching(false))
    }, SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [query, page])

  async function handleAssign() {
    if (!selectedId) return
    setSubmitting(true)
    setError(undefined)
    const response = await apiPost('/licenses/bulk-transfer/', {
      license_ids: licenses.map((l) => l.id),
      owner_id: Number(selectedId),
      note,
    }).catch(() => null)
    setSubmitting(false)
    if (!response) {
      setError('Could not reach the server.')
      return
    }
    if (!response.ok) {
      const detail = await response
        .json()
        .then((data: unknown) => (typeof data === 'object' && data && 'detail' in data ? (data as { detail?: unknown }).detail : undefined))
        .catch(() => undefined)
      setError(typeof detail === 'string' ? detail : 'Could not complete the bulk transfer. Try again.')
      return
    }
    setResult((await response.json()) as BulkTransferResult)
  }

  if (result) {
    const selected = results.find((u) => String(u.id) === selectedId)
    return (
      <Card padding="lg">
        <div className="flex flex-col gap-4">
          <Text variant="title">Bulk transfer complete</Text>
          <Text muted>
            {result.transferred.length} of {licenses.length} license(s) now belong to {selected?.email ?? 'that account'}.
          </Text>
          {result.failed.length > 0 && (
            <div className="flex flex-col gap-2">
              <Text variant="caption" muted>
                {result.failed.length} skipped:
              </Text>
              <ul className="flex flex-col gap-1 text-sm text-text-heading">
                {result.failed.map((f) => (
                  <li key={f.license_id} className="flex items-center gap-2">
                    <span className="font-mono">{f.license_key ?? `#${f.license_id}`}</span>
                    <Badge tone="warning">{FAILURE_REASON_LABEL[f.reason] ?? f.reason}</Badge>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <Button onPress={onDone}>Close</Button>
          </div>
        </div>
      </Card>
    )
  }

  return (
    <Card padding="lg">
      <div className="flex flex-col gap-4">
        <Text variant="title">Bulk transfer {licenses.length} license(s)</Text>
        <Text variant="caption" muted>
          Moves ownership immediately -- unlike a single Transfer, there's no accept step for the recipient.
        </Text>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <label htmlFor="bulk-transfer-search" className="text-sm font-medium text-text-heading">
              Search by email
            </label>
            <input
              id="bulk-transfer-search"
              type="email"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setPage(1)
                setSelectedId('')
                setSearching(true)
              }}
              placeholder="name@example.com"
              className="rounded-md border border-border bg-bg px-3 py-2 text-md text-text-heading outline-none focus:border-accent"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="bulk-transfer-user" className="text-sm font-medium text-text-heading">
              Matching accounts {searching && '(searching…)'}
            </label>
            <select
              id="bulk-transfer-user"
              value={selectedId}
              onChange={(event) => setSelectedId(event.target.value)}
              className="rounded-md border border-border bg-bg px-3 py-2 text-md text-text-heading outline-none focus:border-accent"
            >
              <option value="">{results.length === 0 ? 'No matches' : 'Select an account…'}</option>
              {results.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name ? `${u.name} <${u.email}>` : u.email}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1}
                onPress={() => {
                  setPage((p) => p - 1)
                  setSearching(true)
                }}
              >
                Prev
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={!hasMore}
                onPress={() => {
                  setPage((p) => p + 1)
                  setSearching(true)
                }}
              >
                Next
              </Button>
              <Text variant="caption" muted>
                Page {page}
              </Text>
            </div>
          </div>
        </div>
        <div className="flex flex-col gap-1 sm:max-w-sm">
          <label htmlFor="bulk-transfer-note" className="text-sm font-medium text-text-heading">
            Note (optional)
          </label>
          <input
            id="bulk-transfer-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            className="rounded-md border border-border bg-bg px-3 py-2 text-md text-text-heading outline-none focus:border-accent"
          />
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="flex items-center gap-3">
          <Button onPress={() => void handleAssign()} loading={submitting} disabled={!selectedId}>
            Transfer {licenses.length} license(s)
          </Button>
          <Button variant="secondary" onPress={onCancel}>
            Cancel
          </Button>
        </div>
      </div>
    </Card>
  )
}
