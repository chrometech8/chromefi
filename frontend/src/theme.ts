export const THEME_PREFERENCES = ['system', 'light', 'dark'] as const

export type ThemePreference = (typeof THEME_PREFERENCES)[number]

const STORAGE_KEY = 'chromefi-manager-theme'

export function getStoredThemePreference(): ThemePreference {
  const stored = window.localStorage.getItem(STORAGE_KEY)
  // Defaults to 'light' (not 'system') for a first-time visitor -- a
  // predictable default regardless of the visitor's own OS/browser
  // dark-mode setting, rather than inheriting it. 'system' and 'dark'
  // stay available as explicit choices in Settings.
  return (THEME_PREFERENCES as readonly string[]).includes(stored ?? '') ? (stored as ThemePreference) : 'light'
}

/** Applies a preference to the live document -- `system` means "no explicit choice",
 * so it clears the attribute and lets the `prefers-color-scheme` media query decide. */
export function applyThemePreference(preference: ThemePreference): void {
  if (preference === 'system') document.documentElement.removeAttribute('data-theme')
  else document.documentElement.setAttribute('data-theme', preference)
}

export function setThemePreference(preference: ThemePreference): void {
  window.localStorage.setItem(STORAGE_KEY, preference)
  applyThemePreference(preference)
}

/** The accent color itself (separate from light/dark) -- "default" is the
 * app's own purple with no override needed; the rest each override just
 * --color-accent/-bg/-border in theme.css, applied via [data-accent] so
 * they layer on top of whichever light/dark theme is active. */
export const ACCENT_VARIANTS = ['default', 'indigo', 'blue', 'green', 'red', 'gray'] as const

export type AccentVariant = (typeof ACCENT_VARIANTS)[number]

const ACCENT_STORAGE_KEY = 'chromefi-manager-accent'

export function getStoredAccentVariant(): AccentVariant {
  const stored = window.localStorage.getItem(ACCENT_STORAGE_KEY)
  return (ACCENT_VARIANTS as readonly string[]).includes(stored ?? '') ? (stored as AccentVariant) : 'default'
}

export function applyAccentVariant(variant: AccentVariant): void {
  if (variant === 'default') document.documentElement.removeAttribute('data-accent')
  else document.documentElement.setAttribute('data-accent', variant)
}

export function setAccentVariant(variant: AccentVariant): void {
  window.localStorage.setItem(ACCENT_STORAGE_KEY, variant)
  applyAccentVariant(variant)
}
