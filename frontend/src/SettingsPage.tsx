import { useEffect, useState } from 'react'
import { Alert, Badge, Button, Card, Table, Text, TextField, type TableColumn } from '@ds'
import { apiDelete, apiGet, apiPost } from './api.ts'
import {
  ACCENT_VARIANTS,
  getStoredAccentVariant,
  getStoredThemePreference,
  setAccentVariant,
  setThemePreference,
  THEME_PREFERENCES,
  type AccentVariant,
  type ThemePreference,
} from './theme.ts'
import type { SessionUser } from './useAuthSession.ts'

type AlertRecipient = { id: number; email: string }

const colorModeLabels: Record<ThemePreference, string> = {
  light: 'Light',
  dark: 'Dark',
  system: 'Auto',
}

// Full, static class names (not built from a template string) -- Tailwind's
// scanner only picks up class names it can see written out literally
// somewhere in the source, even inside an object like this one.
const accentSwatchBgClass: Record<AccentVariant, string> = {
  default: 'bg-swatch-default',
  indigo: 'bg-swatch-indigo',
  blue: 'bg-swatch-blue',
  green: 'bg-swatch-green',
  red: 'bg-swatch-red',
  gray: 'bg-swatch-gray',
}

// GitLab tints the whole mock preview "shell" with a faint wash of the
// variant's own color, not just its accent bars -- Default/Gray have no
// hue to wash with, so those two stay on the page's own neutral surface.
const accentSwatchShellBgClass: Record<AccentVariant, string> = {
  default: 'bg-code-bg',
  indigo: 'bg-swatch-indigo/8',
  blue: 'bg-swatch-blue/8',
  green: 'bg-swatch-green/8',
  red: 'bg-swatch-red/8',
  gray: 'bg-code-bg',
}

const accentLabels: Record<AccentVariant, string> = {
  default: 'Default',
  indigo: 'Indigo',
  blue: 'Blue',
  green: 'Green',
  red: 'Red',
  gray: 'Gray',
}

function ColorModePicker() {
  const [preference, setPreference] = useState<ThemePreference>(getStoredThemePreference)

  function change(next: ThemePreference) {
    setPreference(next)
    setThemePreference(next)
  }

  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium text-text-heading">Color mode</span>
      <Text variant="caption" muted>
        Choose a color mode.
      </Text>
      <div className="mt-1 inline-flex w-fit rounded-md border border-border bg-bg p-[3px]">
        {THEME_PREFERENCES.map((pref) => (
          <button
            key={pref}
            type="button"
            onClick={() => change(pref)}
            className={[
              'cursor-pointer rounded-[4px] px-4 py-1.5 text-sm font-medium transition-colors',
              preference === pref
                ? 'border border-accent-border bg-accent-bg text-accent'
                : 'border border-transparent text-text hover:text-text-heading',
            ].join(' ')}
          >
            {colorModeLabels[pref]}
          </button>
        ))}
      </div>
    </div>
  )
}

function ThemeSwatch({ variant, selected, onSelect }: { variant: AccentVariant; selected: boolean; onSelect: () => void }) {
  const swatchBg = accentSwatchBgClass[variant]
  const shellBg = accentSwatchShellBgClass[variant]
  return (
    <button
      type="button"
      onClick={onSelect}
      className="flex w-[170px] cursor-pointer flex-col items-start gap-2 text-left"
    >
      <span
        className={[
          'flex h-[100px] w-full overflow-hidden rounded-md border',
          shellBg,
          selected ? 'border-2 border-accent' : 'border-border',
        ].join(' ')}
      >
        {/* Mock mini sidebar, tinted with this variant's own swatch color -- not this page's live one. */}
        <span className="flex w-[34px] shrink-0 flex-col gap-1.5 border-r border-border p-1.5">
          <span className={['h-[5px] w-full rounded-full', swatchBg].join(' ')} />
          <span className="h-[5px] w-3/4 rounded-full bg-border" />
          <span className="h-[5px] w-full rounded-full bg-border" />
        </span>
        {/* Mock content area */}
        <span className="flex flex-1 flex-col gap-1.5 p-2">
          <span className={['h-[6px] w-2/3 rounded-full', swatchBg].join(' ')} />
          <span className="h-[5px] w-1/2 rounded-full bg-border" />
          <span className="mt-1 flex-1 rounded-sm bg-border" />
        </span>
      </span>
      <span className="flex items-center gap-2 text-sm text-text">
        <span
          className={[
            'flex size-[16px] shrink-0 items-center justify-center rounded-full border',
            selected ? 'border-accent' : 'border-border',
          ].join(' ')}
        >
          {selected && <span className="size-[8px] rounded-full bg-accent" />}
        </span>
        {accentLabels[variant]}
      </span>
    </button>
  )
}

function AppearanceCard() {
  const [accent, setAccent] = useState<AccentVariant>(getStoredAccentVariant)

  function change(next: AccentVariant) {
    setAccent(next)
    setAccentVariant(next)
  }

  return (
    <Card padding="lg">
      <div className="flex flex-col gap-6">
        <div>
          <Text variant="title">Appearance</Text>
          <Text variant="caption" muted>
            Choose a light or dark theme, or follow your system's own setting, and pick an accent color.
          </Text>
        </div>

        <ColorModePicker />

        <div className="flex flex-col gap-2 border-t border-border pt-5">
          <span className="text-sm font-medium text-text-heading">Theme</span>
          <Text variant="caption" muted>
            Select the accent color for the application interface.
          </Text>
          <div className="mt-2 flex flex-wrap gap-5">
            {ACCENT_VARIANTS.map((variant) => (
              <ThemeSwatch key={variant} variant={variant} selected={accent === variant} onSelect={() => change(variant)} />
            ))}
          </div>
        </div>
      </div>
    </Card>
  )
}

function AlertRecipientsCard() {
  const [recipients, setRecipients] = useState<AlertRecipient[] | undefined>()
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string>()
  const [submitting, setSubmitting] = useState(false)
  const [busyId, setBusyId] = useState<number | null>(null)

  function load() {
    apiGet('/alerts/recipients/')
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        setRecipients((await response.json()) as AlertRecipient[])
      })
      .catch(() => {})
  }

  useEffect(load, [])

  async function handleAdd() {
    setSubmitting(true)
    setError(undefined)
    const response = await apiPost('/alerts/recipients/', { email }).catch(() => null)
    setSubmitting(false)
    if (!response) {
      setError('Could not reach the server.')
      return
    }
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null)
      const detail = typeof body === 'object' && body !== null && 'detail' in body ? String(body.detail) : undefined
      setError(detail ?? 'Check the email and try again.')
      return
    }
    setEmail('')
    load()
  }

  async function handleRemove(recipient: AlertRecipient) {
    setBusyId(recipient.id)
    const response = await apiDelete(`/alerts/recipients/${recipient.id}/`).catch(() => null)
    setBusyId(null)
    if (response?.ok) load()
  }

  const columns: TableColumn<AlertRecipient>[] = [
    { key: 'email', header: 'Email' },
    {
      key: 'actions',
      header: 'Actions',
      srOnly: true,
      render: (r) => (
        <div className="flex justify-end">
          <Button variant="danger" size="sm" loading={busyId === r.id} onPress={() => void handleRemove(r)}>
            Remove
          </Button>
        </div>
      ),
    },
  ]

  return (
    <Card padding="lg">
      <div className="flex flex-col gap-4">
        <div>
          <Text variant="title">Alert Recipients</Text>
          <Text variant="caption" muted>
            Every email here gets notified for system activity -- licenses generated/transferred/status changes,
            members invited/role changes/blocked, and firmware published.
          </Text>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[16rem] flex-1">
            <TextField label="Email" kind="email" value={email} onChange={setEmail} />
          </div>
          <Button onPress={() => void handleAdd()} loading={submitting} disabled={!email}>
            Add
          </Button>
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
        {recipients && (
          <Table columns={columns} rows={recipients} getRowKey={(r) => String(r.id)} emptyMessage="No alert recipients yet." />
        )}
      </div>
    </Card>
  )
}

export type SettingsPageProps = {
  user: SessionUser
}

export function SettingsPage({ user }: SettingsPageProps) {
  return (
    <div className="flex flex-col gap-6">
      <Text variant="display">Settings</Text>
      <Card padding="lg">
        <div className="flex flex-col gap-4">
          <Text variant="title">Your account</Text>
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <Text variant="caption" muted>
                Name
              </Text>
              <Text>{user.name || '—'}</Text>
            </div>
            <div className="flex items-center justify-between">
              <Text variant="caption" muted>
                Email
              </Text>
              <Text>{user.email}</Text>
            </div>
            <div className="flex items-center justify-between">
              <Text variant="caption" muted>
                Role
              </Text>
              <Badge tone={user.role === 'admin' ? 'accent' : 'neutral'}>{user.role}</Badge>
            </div>
          </div>
        </div>
      </Card>
      <AppearanceCard />
      {user.role === 'admin' && <AlertRecipientsCard />}
    </div>
  )
}
