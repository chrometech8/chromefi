import { useState } from 'react'
import { Badge, Card, Text } from '@ds'
import { getStoredThemePreference, setThemePreference, THEME_PREFERENCES, type ThemePreference } from './theme.ts'
import type { SessionUser } from './useAuthSession.ts'

const themeLabels: Record<ThemePreference, string> = {
  system: 'Match system',
  light: 'Light',
  dark: 'Dark',
}

function AppearanceCard() {
  const [preference, setPreference] = useState<ThemePreference>(getStoredThemePreference)

  function change(next: ThemePreference) {
    setPreference(next)
    setThemePreference(next)
  }

  return (
    <Card padding="lg">
      <div className="flex flex-col gap-4">
        <Text variant="title">Appearance</Text>
        <Text variant="caption" muted>
          Choose a light or dark theme, or follow your system's own setting.
        </Text>
        <div className="flex max-w-[16rem] flex-col gap-1">
          <label htmlFor="theme-preference" className="text-sm font-medium text-text-heading">
            Theme
          </label>
          <select
            id="theme-preference"
            value={preference}
            onChange={(event) => change(event.target.value as ThemePreference)}
            className="rounded-md border border-border bg-bg px-3 py-2 text-md text-text-heading outline-none focus:border-accent"
          >
            {THEME_PREFERENCES.map((pref) => (
              <option key={pref} value={pref}>
                {themeLabels[pref]}
              </option>
            ))}
          </select>
        </div>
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
    </div>
  )
}
