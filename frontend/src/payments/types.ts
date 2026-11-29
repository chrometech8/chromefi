export type PurchaseTier = 'regular' | 'bundled' | 'distributor'

export type PurchaseStatus = 'pending' | 'paid' | 'failed' | 'expired'

export type LicensePurchase = {
  referenceId: string
  tier: PurchaseTier
  quantity: number
  unitPricePhp: string
  totalPhp: string
  status: PurchaseStatus
  checkoutUrl: string
  expiresAt: string | null
  paidAt: string | null
  issuedLicenseKeys: string[]
  createdAt: string
}

export type CartLine = {
  tier: PurchaseTier
  label: string
  quantity: number
  unitPricePhp: number
  totalPhp: number
}

export function formatPeso(value: number): string {
  return `₱${value.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}
