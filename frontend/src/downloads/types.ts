export const DEVICE_MODELS = ['comfast_ew71', 'esp32', 'flasher', 'comfast_ew71_stock'] as const

export type DeviceModel = (typeof DEVICE_MODELS)[number]

export const DEVICE_MODEL_LABELS: Record<DeviceModel, string> = {
  comfast_ew71: 'Comfast EW-71',
  esp32: 'ESP32 Coinslot',
  flasher: 'ChromeFi Flasher',
  comfast_ew71_stock: 'Comfast EW-71 Stock',
}

export type FirmwareImage = {
  id: number
  deviceModel: DeviceModel
  version: string
  originalFilename: string
  fileSize: number
  notes: string
  isActive: boolean
  uploadedByEmail: string | null
  uploadedAt: string
  url: string
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024
  let unitIndex = 0
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex += 1
  }
  return `${value.toFixed(1)} ${units[unitIndex]}`
}
