/** Shapes returned by /api/tv/ (backend/tv/services.py). */

export type TvCountry = {
  code: string
  name: string
  flag: string
}

export type TvCountriesResponse = {
  default: string
  countries: TvCountry[]
}

export type TvChannel = {
  id: string
  name: string
  /** https logo URL, or "" when there's none. */
  logo: string
  categories: string[]
  quality: string
  geoBlocked: boolean
  notAlwaysOn: boolean
  /** Playable stream URLs, best first; the player falls back down the list. */
  streams: string[]
}

export type TvChannelsResponse = {
  country: string
  channels: TvChannel[]
}

export const ALL_CATEGORIES = 'all'

/** Channels matching the category and the search text (name, case-insensitive). */
export function filterChannels(channels: TvChannel[], category: string, search: string): TvChannel[] {
  const needle = search.trim().toLowerCase()
  return channels.filter(
    (c) =>
      (category === ALL_CATEGORIES || c.categories.includes(category)) &&
      (needle === '' || c.name.toLowerCase().includes(needle)),
  )
}

/** Every category used by these channels, alphabetically. */
export function channelCategories(channels: TvChannel[]): string[] {
  return [...new Set(channels.flatMap((c) => c.categories))].sort((a, b) => a.localeCompare(b))
}
