import { useEffect, useState } from 'react'
import { Alert, Button, Card, Text } from '@ds'
import { apiGet, apiPost } from '../api.ts'
import type { License, UserSearchResult } from './types.ts'

const SEARCH_DEBOUNCE_MS = 300

/** Shared by the admin License Keys page (any license, fuzzy paginated
 * search) and a member's own Machines/Licensing page (self-service, exact-
 * match-only search -- see accounts.views.UserSearchView on the backend).
 * The UI doesn't need to know which mode it's in: it just renders
 * whatever the endpoint returns. */
export function TransferPanel({ license, onDone, onCancel }: { license: License; onDone: () => void; onCancel: () => void }) {
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [results, setResults] = useState<UserSearchResult[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [searching, setSearching] = useState(false)
  const [selectedId, setSelectedId] = useState('')
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string>()
  const [sentTo, setSentTo] = useState<string>()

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
    const selected = results.find((u) => String(u.id) === selectedId)
    setSubmitting(true)
    setError(undefined)
    const response = await apiPost(`/licenses/${license.id}/transfer/`, {
      owner_id: Number(selectedId),
      note,
    }).catch(() => null)
    setSubmitting(false)
    if (!response) {
      setError('Could not reach the server.')
      return
    }
    if (!response.ok) {
      // Several distinct failure reasons (already pending, not transferable
      // while suspended/expired/revoked, same owner) all use this same
      // status code -- read the server's own message instead of guessing
      // from the status code alone.
      const detail = await response
        .json()
        .then((data: unknown) => (typeof data === 'object' && data && 'detail' in data ? (data as { detail?: unknown }).detail : undefined))
        .catch(() => undefined)
      setError(typeof detail === 'string' ? detail : 'Could not send that offer. Try again.')
      return
    }
    setSentTo(selected?.email ?? 'that account')
  }

  if (sentTo) {
    return (
      <Card padding="lg">
        <div className="flex flex-col gap-4">
          <Text variant="title">Transfer offer sent</Text>
          <Text muted>
            {sentTo} will see this under Licensing &gt; License Offers and needs to accept it before the license
            moves to their account.
          </Text>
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
        <Text variant="title">
          Transfer <span className="font-mono">{license.licenseKey}</span>
        </Text>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <label htmlFor="transfer-search" className="text-sm font-medium text-text-heading">
              Search by email
            </label>
            <input
              id="transfer-search"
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
            <label htmlFor="transfer-user" className="text-sm font-medium text-text-heading">
              Matching accounts {searching && '(searching…)'}
            </label>
            <select
              id="transfer-user"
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
          <label htmlFor="transfer-note" className="text-sm font-medium text-text-heading">
            Note (optional)
          </label>
          <input
            id="transfer-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            className="rounded-md border border-border bg-bg px-3 py-2 text-md text-text-heading outline-none focus:border-accent"
          />
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="flex items-center gap-3">
          <Button onPress={() => void handleAssign()} loading={submitting} disabled={!selectedId}>
            Send transfer offer
          </Button>
          <Button variant="secondary" onPress={onCancel}>
            Cancel
          </Button>
        </div>
      </div>
    </Card>
  )
}
