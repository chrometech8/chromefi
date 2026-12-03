import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Avatar, Card, Select, Spinner, Text, TextField } from '@ds'
import { apiGet } from '../api.ts'
import { TvPlayer } from './TvPlayer.tsx'
import {
  ALL_CATEGORIES,
  channelCategories,
  filterChannels,
  type TvChannel,
  type TvChannelsResponse,
  type TvCountriesResponse,
} from './types.ts'

/** Rendering every channel of a big country (the US has 1,000+) at once is
 * slow and unscannable; past this, ask the viewer to search instead. */
const LIST_LIMIT = 150

const FALLBACK_COUNTRY = 'PH'

type ChannelsState = { country: string; channels: TvChannel[]; error?: undefined } | { country: string; error: string }

async function getJson<T>(path: string): Promise<T> {
  const response = await apiGet(path)
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = body && typeof body === 'object' && 'detail' in body ? String(body.detail) : ''
    throw new Error(detail || `HTTP ${response.status}`)
  }
  return body as T
}

function errorText(err: unknown) {
  return err instanceof Error ? err.message : String(err)
}

function ChannelLogo({ channel }: { channel: TvChannel }) {
  const [broken, setBroken] = useState(false)
  if (!channel.logo || broken) return <Avatar name={channel.name} size="md" />
  return (
    <img
      src={channel.logo}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
      className="size-[36px] shrink-0 rounded-md bg-code-bg object-contain"
    />
  )
}

export function TvPage() {
  const [countries, setCountries] = useState<TvCountriesResponse>()
  const [countriesError, setCountriesError] = useState<string>()
  const [pickedCountry, setPickedCountry] = useState<string>()
  const [channelsState, setChannelsState] = useState<ChannelsState>()
  const [category, setCategory] = useState(ALL_CATEGORIES)
  const [search, setSearch] = useState('')
  const [watching, setWatching] = useState<TvChannel>()
  const playerRef = useRef<HTMLDivElement>(null)

  const country = pickedCountry ?? countries?.default ?? FALLBACK_COUNTRY

  useEffect(() => {
    getJson<TvCountriesResponse>('/tv/countries/')
      .then(setCountries)
      .catch((err: unknown) => setCountriesError(errorText(err)))
  }, [])

  useEffect(() => {
    let cancelled = false
    getJson<TvChannelsResponse>(`/tv/channels/?country=${encodeURIComponent(country)}`)
      .then((body) => {
        if (!cancelled) setChannelsState({ country, channels: body.channels })
      })
      .catch((err: unknown) => {
        if (!cancelled) setChannelsState({ country, error: errorText(err) })
      })
    return () => {
      cancelled = true
    }
  }, [country])

  const loaded = channelsState?.country === country ? channelsState : undefined
  const channels = loaded?.error === undefined ? loaded?.channels : undefined
  const categories = useMemo(() => channelCategories(channels ?? []), [channels])
  const matches = useMemo(() => filterChannels(channels ?? [], category, search), [channels, category, search])
  const shown = matches.slice(0, LIST_LIMIT)

  function watch(channel: TvChannel) {
    setWatching(channel)
    // On a phone the list is below the player; bring the player back up.
    playerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }

  function changeCountry(code: string) {
    setPickedCountry(code)
    setCategory(ALL_CATEGORIES)
  }

  const countryOptions = (countries?.countries ?? [{ code: country, name: country, flag: '' }]).map((c) => ({
    value: c.code,
    label: c.flag ? `${c.flag} ${c.name}` : c.name,
  }))
  const categoryOptions = [
    { value: ALL_CATEGORIES, label: 'All categories' },
    ...categories.map((c) => ({ value: c, label: c })),
  ]

  return (
    <div className="flex flex-col gap-6">
      <Text variant="display">Live TV</Text>
      <Text variant="caption" muted>
        Free-to-air channels from around the world, listed by the open iptv-org project. Video streams straight from
        each broadcaster, so a channel can be offline or limited to its home country, and watching uses your own data.
      </Text>

      {countriesError && <Alert tone="warning">Couldn't load the country list ({countriesError}).</Alert>}

      <div className="grid gap-4 sm:grid-cols-3">
        <Select label="Country" value={country} onChange={changeCountry} options={countryOptions} />
        <Select
          label="Category"
          value={category}
          onChange={setCategory}
          options={categoryOptions}
          disabled={!channels?.length}
        />
        <TextField label="Search channels" value={search} onChange={setSearch} />
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div ref={playerRef} className="scroll-mt-4">
          <Card>
            {watching ? (
              <TvPlayer key={watching.id} channel={watching} />
            ) : (
              <div className="flex aspect-video flex-col items-center justify-center gap-2 rounded-md bg-code-bg p-6 text-center">
                <Text variant="title">Pick a channel</Text>
                <Text variant="caption" muted>
                  Choose one from the list to start watching. You can keep browsing other countries while it plays.
                </Text>
              </div>
            )}
          </Card>
        </div>

        <Card padding="sm">
          <div className="flex items-center justify-between gap-2 px-1 pb-3">
            <Text variant="title">Channels</Text>
            {channels && (
              <Text variant="caption" muted>
                {matches.length === channels.length ? channels.length : `${matches.length} of ${channels.length}`}
              </Text>
            )}
          </div>

          {!loaded && <Spinner fullPage />}
          {loaded?.error !== undefined && <Alert tone="danger">Couldn't load channels ({loaded.error}).</Alert>}
          {channels && channels.length === 0 && (
            <div className="px-1 pb-2">
              <Text variant="caption" muted>
                No free channels that play in a browser are listed for this country yet. Try International.
              </Text>
            </div>
          )}
          {channels && channels.length > 0 && matches.length === 0 && (
            <div className="px-1 pb-2">
              <Text variant="caption" muted>
                No channels match. Try another category or search.
              </Text>
            </div>
          )}

          {shown.length > 0 && (
            <ul className="m-0 flex max-h-[640px] list-none flex-col gap-1 overflow-y-auto p-0">
              {shown.map((channel) => {
                const active = watching?.id === channel.id
                return (
                  <li key={channel.id}>
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => watch(channel)}
                      className={
                        active
                          ? 'flex w-full cursor-pointer items-center gap-3 rounded-md border border-accent-border bg-accent-bg p-2 text-left'
                          : 'flex w-full cursor-pointer items-center gap-3 rounded-md border border-transparent bg-transparent p-2 text-left hover:bg-code-bg'
                      }
                    >
                      <ChannelLogo channel={channel} />
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate font-sans text-sm font-medium text-text-heading">
                          {channel.name}
                        </span>
                        <span className="truncate font-sans text-sm text-text">
                          {[channel.categories.join(', '), channel.quality, channel.geoBlocked && 'Geo-blocked']
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          {matches.length > shown.length && (
            <div className="px-1 pt-3">
              <Text variant="caption" muted>
                Showing the first {LIST_LIMIT}. Search or pick a category to find others.
              </Text>
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
