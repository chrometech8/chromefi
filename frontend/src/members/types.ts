export const ROLES = ['admin', 'member', 'technician'] as const

export type Role = (typeof ROLES)[number]

export type Member = {
  id: number
  email: string
  name: string
  role: Role
  isActive: boolean
  hasSetPassword: boolean
  isDistributor: boolean
}

export type MemberLicenseStats = {
  licenseAvailable: number
  licenseUsed: number
  totalMachinesActive: number
  trialMachinesActivated: number
  trialMachinesExpired: number
}
