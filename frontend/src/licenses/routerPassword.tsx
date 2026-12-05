import { useState } from 'react'
import { CopyableValue, Text } from '@ds'
import { apiPost } from '../api.ts'
import type { License } from './types.ts'

async function fetchSecret(path: string, field: string): Promise<string | null> {
  const response = await apiPost(path)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const body = (await response.json()) as Record<string, string | null>
  return body[field] ?? null
}

const eyeOpen = (
  <>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.75}
      d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z"
    />
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
  </>
)

const eyeClosed = (
  <path
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth={1.75}
    d="M3.98 8.223A10.477 10.477 0 001.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.45 10.45 0 0112 4.5c4.756 0 8.773 3.162 10.065 7.498a10.523 10.523 0 01-4.293 5.774M6.228 6.228L3 3m3.228 3.228l3.65 3.65m7.894 7.894L21 21m-3.228-3.228l-3.65-3.65m0 0a3 3 0 10-4.243-4.243m4.242 4.242L9.88 9.88"
  />
)

type HiddenSecretProps = {
  /** When the router last sent it; null if it never has. */
  savedAt: string | null
  /** The reveal endpoint (POST) and the response field holding the value. */
  path: string
  field: string
  /** What it is, for the button and copy labels ("router admin password"). */
  name: string
}

/** A secret the router reported, hidden until the eye button is pressed.
 * It's only fetched then (each reveal is logged on the server), and
 * forgotten again when hidden. */
function HiddenSecretValue({ savedAt, path, field, name }: HiddenSecretProps) {
  const [password, setPassword] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  if (!savedAt) {
    return (
      <Text variant="caption" muted>
        Not on record yet
      </Text>
    )
  }

  const shown = password !== null

  async function toggle() {
    if (shown) {
      setPassword(null)
      return
    }
    setBusy(true)
    setError(undefined)
    try {
      const value = await fetchSecret(path, field)
      if (value === null) setError('Not readable: the router will send it again.')
      else setPassword(value)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const label = `${shown ? 'Hide' : 'Show'} ${name}`
  return (
    <span className="flex flex-col gap-1">
      <span className="inline-flex items-center gap-1.5">
        {password !== null ? (
          <CopyableValue value={password} label={`Copy ${name}`} />
        ) : (
          <span className="font-mono tracking-widest" aria-label="Hidden">
            ••••••••
          </span>
        )}
        <button
          type="button"
          onClick={() => void toggle()}
          disabled={busy}
          title={label}
          aria-label={label}
          aria-pressed={shown}
          className="flex size-[24px] shrink-0 cursor-pointer items-center justify-center rounded text-text hover:bg-code-bg hover:text-text-heading disabled:cursor-wait disabled:opacity-50"
        >
          <svg className="size-[16px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            {shown ? eyeClosed : eyeOpen}
          </svg>
        </button>
      </span>
      {error && (
        <Text variant="caption" muted>
          {error}
        </Text>
      )}
    </span>
  )
}

/** The router's local admin page password. */
export function RouterPasswordValue({ license }: { license: License }) {
  return (
    <HiddenSecretValue
      savedAt={license.routerPasswordSavedAt}
      path={`/licenses/${license.id}/router-password/`}
      field="password"
      name="router admin password"
    />
  )
}

/** The shared secret pairing the machine's ESP32 coinslot with the router:
 * what the Flasher needs to re-provision that coinslot. */
export function CoinslotSecretValue({ license }: { license: License }) {
  return (
    <HiddenSecretValue
      savedAt={license.coinslotSecretSavedAt}
      path={`/licenses/${license.id}/coinslot-secret/`}
      field="secret"
      name="coinslot shared secret"
    />
  )
}
