import { describe, expect, it } from 'vitest'
import { memberLicenseStatus } from './types'

describe('memberLicenseStatus', () => {
  it('shows a pending transfer regardless of status or device binding', () => {
    expect(memberLicenseStatus({ status: 'active', deviceId: '', hasPendingTransfer: true })).toEqual({
      label: 'pending transfer',
      tone: 'accent',
    })
    expect(memberLicenseStatus({ status: 'suspended', deviceId: 'AA:BB:CC', hasPendingTransfer: true })).toEqual({
      label: 'pending transfer',
      tone: 'accent',
    })
  })

  it('shows the raw status as-is when not active', () => {
    expect(memberLicenseStatus({ status: 'suspended', deviceId: 'AA:BB:CC', hasPendingTransfer: false })).toEqual({
      label: 'suspended',
      tone: 'warning',
    })
    expect(memberLicenseStatus({ status: 'expired', deviceId: '', hasPendingTransfer: false })).toEqual({
      label: 'expired',
      tone: 'neutral',
    })
    expect(memberLicenseStatus({ status: 'revoked', deviceId: '', hasPendingTransfer: false })).toEqual({
      label: 'revoked',
      tone: 'danger',
    })
  })

  it('shows "Available" for an active, unbound license', () => {
    expect(memberLicenseStatus({ status: 'active', deviceId: '', hasPendingTransfer: false })).toEqual({
      label: 'Available',
      tone: 'accent',
    })
  })

  it('shows "Used" for an active license bound to a device', () => {
    expect(memberLicenseStatus({ status: 'active', deviceId: 'AA:BB:CC', hasPendingTransfer: false })).toEqual({
      label: 'Used',
      tone: 'success',
    })
  })
})
