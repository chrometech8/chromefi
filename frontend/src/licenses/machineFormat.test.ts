import { describe, expect, it } from 'vitest'
import { formatAgo, formatDuration, formatKb, formatUsage, lastBootAt, wanProtocolLabel } from './machineFormat'

describe('formatDuration', () => {
  it('shows the largest units only', () => {
    expect(formatDuration(93784)).toBe('1d 2h 3m')
    expect(formatDuration(7260)).toBe('2h 1m')
    expect(formatDuration(125)).toBe('2m')
    expect(formatDuration(42)).toBe('42s')
  })
})

describe('formatKb / formatUsage', () => {
  it('picks a readable unit', () => {
    expect(formatKb(512)).toBe('512 KB')
    expect(formatKb(62000)).toBe('61 MB')
    expect(formatKb(1572864)).toBe('1.5 GB')
  })

  it('shows used of total with a percentage, or nothing when unknown', () => {
    expect(formatUsage(2048, 8192)).toBe('2 MB of 8 MB (25%)')
    expect(formatUsage(undefined, 8192)).toBe('')
    expect(formatUsage(1, 0)).toBe('')
  })
})

describe('formatAgo', () => {
  const now = Date.parse('2026-12-03T10:00:00Z')
  it('is coarse', () => {
    expect(formatAgo('2026-12-03T09:59:30Z', now)).toBe('just now')
    expect(formatAgo('2026-12-03T09:55:00Z', now)).toBe('5 min ago')
    expect(formatAgo('2026-12-03T07:00:00Z', now)).toBe('3 h ago')
    expect(formatAgo('2026-12-02T09:00:00Z', now)).toBe('1 day ago')
  })
})

describe('lastBootAt', () => {
  it('subtracts uptime from the report time', () => {
    expect(lastBootAt('2026-12-03T10:00:00Z', 3600).toISOString()).toBe('2026-12-03T09:00:00.000Z')
  })
})

describe('wanProtocolLabel', () => {
  it('names known protocols', () => {
    expect(wanProtocolLabel('pppoe')).toBe('PPPoE')
    expect(wanProtocolLabel('lte')).toBe('LTE')
  })
})
