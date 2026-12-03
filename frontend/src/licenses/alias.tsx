import { useState } from 'react'
import { Button, Text, TextField } from '@ds'
import { apiPatch } from '../api.ts'
import { aliasError } from './aliasRules.ts'
import type { License } from './types.ts'

async function saveAlias(license: License, alias: string): Promise<License> {
  const response = await apiPatch(`/licenses/${license.id}/alias/`, { alias })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const fieldError =
      body && typeof body === 'object' && 'alias' in body && Array.isArray(body.alias) ? String(body.alias[0]) : ''
    throw new Error(fieldError || `HTTP ${response.status}`)
  }
  return body as License
}

type MachineAliasCellProps = {
  license: License
  /** Called with the server's updated row after a rename. */
  onChange: (license: License) => void
}

/** The machine's alias, renamable in place. The router picks the new name
 * up from its next heartbeat (every 2 minutes); a rename on the router's
 * own System page shows up here the same way. */
export function MachineAliasCell({ license, onChange }: MachineAliasCellProps) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  function start() {
    setDraft(license.alias)
    setError(undefined)
    setEditing(true)
  }

  async function save() {
    const alias = draft.trim()
    const invalid = aliasError(alias)
    if (invalid) return setError(invalid)
    setBusy(true)
    setError(undefined)
    try {
      onChange(await saveAlias(license, alias))
      setEditing(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  if (!editing) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        {license.alias ? (
          <span className="font-medium text-text-heading">{license.alias}</span>
        ) : (
          <Text variant="caption" muted>
            No alias
          </Text>
        )}
        <Button variant="ghost" size="sm" onPress={start}>
          {license.alias ? 'Rename' : 'Add alias'}
        </Button>
      </div>
    )
  }

  return (
    <div className="flex min-w-[14rem] flex-col gap-2">
      <TextField label={`Alias for ${license.deviceId}`} value={draft} onChange={setDraft} error={error} />
      <div className="flex gap-2">
        <Button size="sm" loading={busy} onPress={() => void save()}>
          Save
        </Button>
        <Button variant="ghost" size="sm" disabled={busy} onPress={() => setEditing(false)}>
          Cancel
        </Button>
      </div>
    </div>
  )
}
