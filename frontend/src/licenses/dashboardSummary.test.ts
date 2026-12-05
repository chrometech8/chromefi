import { describe, expect, it } from 'vitest'
import { dashboardSummary, daysUntil } from './dashboardSummary'
import type { License } from './types'

const NOW = Date.parse('2026-12-03T10:00:00Z')

function license(overrides: Partial<License>): License {
  return {
    id: 1,
    licenseKey: 'K',
    ownerEmail: 'o@example.com',
    ownerName: 'O',
    deviceId: 'AA',
    alias: '',
    routerPasswordSavedAt: null,
    coinslotSecretSavedAt: null,
    plan: '',
    status: 'active',
    hasPendingTransfer: false,
    issuedAt: '2026-01-01T00:00:00Z',
    expiresAt: null,
    lastValidatedAt: null,
    notes: '',
    firmwareVersion: '1.0.21',
    latestFirmwareVersion: '1.0.21',
    updateAvailable: false,
    lastHeartbeatAt: '2026-12-03T09:59:00Z',
    online: true,
    issues: [],
    deviceStatus: { activeSessions: 4, wifiClients: 7, coinslotOnline: true },
    remoteUpdate: { supported: true, state: 'idle', targetVersion: '', requestedAt: null, error: '' },
    ...overrides,
  }
}

describe('dashboardSummary', () => {
  const licenses = [
    license({ id: 1 }),
    license({
      id: 2,
      deviceStatus: { activeSessions: 2, wifiClients: 3, coinslotOnline: false },
      issues: [
        { code: 'low_memory', severity: 'warning', title: 'Low on memory', detail: '' },
        { code: 'coinslot_offline', severity: 'critical', title: 'Coinslot not detected', detail: '' },
      ],
    }),
    license({
      id: 3,
      online: false,
      deviceStatus: { activeSessions: 9, wifiClients: 9 },
      issues: [{ code: 'offline', severity: 'critical', title: 'Offline', detail: '' }],
    }),
    // Old firmware: no heartbeat, version unknown.
    license({
      id: 4,
      online: false,
      deviceStatus: null,
      updateAvailable: null,
      remoteUpdate: { supported: false, state: 'idle', targetVersion: '', requestedAt: null, error: '' },
    }),
    license({ id: 5, deviceId: '' }),
    license({ id: 6, status: 'suspended' }),
    license({ id: 7, deviceId: '', expiresAt: '2026-12-10T00:00:00Z' }),
    license({ id: 8, deviceId: '', expiresAt: '2027-06-01T00:00:00Z' }),
  ]
  const s = dashboardSummary(licenses, NOW)

  it('counts only online machines toward live numbers', () => {
    expect(s.machines).toHaveLength(4)
    expect(s.reporting).toBe(3)
    expect(s.online).toBe(2)
    expect(s.offline.map((m) => m.id)).toEqual([3])
    expect(s.customersOnline).toBe(6)
    expect(s.wifiDevices).toBe(10)
  })

  it('lists every issue critical first and counts healthy machines', () => {
    expect(s.health.items.map((i) => `${i.machine.id}:${i.issue.code}`)).toEqual([
      '2:coinslot_offline',
      '3:offline',
      '2:low_memory',
    ])
    expect([s.health.critical, s.health.warning, s.health.healthy]).toEqual([2, 1, 1])
  })

  it('counts firmware and licenses', () => {
    expect(s.upToDate).toBe(3)
    expect(s.licenses).toEqual({ total: 8, used: 4, available: 3, inactive: 1 })
    expect(s.expiringSoon.map((l) => l.id)).toEqual([7])
  })
})

describe('daysUntil', () => {
  it('rounds up and never goes negative', () => {
    expect(daysUntil('2026-12-04T09:00:00Z', NOW)).toBe(1)
    expect(daysUntil('2026-12-01T00:00:00Z', NOW)).toBe(0)
  })
})
