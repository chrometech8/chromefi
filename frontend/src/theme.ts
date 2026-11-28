export const THEME_PREFERENCES = ['system', 'light', 'dark'] as const

export type ThemePreference = (typeof THEME_PREFERENCES)[number]

const STORAGE_KEY = 'chromefi-manager-theme'

export function getStoredThemePreference(): ThemePreference {
  const stored = window.localStorage.getItem(STORAGE_KEY)
  return (THEME_PREFERENCES as readonly string[]).includes(stored ?? '') ? (stored as ThemePreference) : 'system'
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
