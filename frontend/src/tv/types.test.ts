import { describe, expect, it } from 'vitest'
import { ALL_CATEGORIES, channelCategories, filterChannels, type TvChannel } from './types'

function channel(name: string, categories: string[]): TvChannel {
  return { id: name, name, logo: '', categories, quality: '', geoBlocked: false, notAlwaysOn: false, streams: [] }
}

const channels = [channel('News One', ['News']), channel('Sports Plus', ['Sports', 'News']), channel('Kids', ['Kids'])]

describe('filterChannels', () => {
  it('keeps everything with no category and no search', () => {
    expect(filterChannels(channels, ALL_CATEGORIES, '  ')).toHaveLength(3)
  })

  it('filters by category and case-insensitive name together', () => {
    expect(filterChannels(channels, 'News', '').map((c) => c.name)).toEqual(['News One', 'Sports Plus'])
    expect(filterChannels(channels, 'News', 'SPORT').map((c) => c.name)).toEqual(['Sports Plus'])
  })
})

describe('channelCategories', () => {
  it('lists each category once, alphabetically', () => {
    expect(channelCategories(channels)).toEqual(['Kids', 'News', 'Sports'])
  })
})
