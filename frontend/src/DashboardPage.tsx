import { useEffect, useState } from 'react'
import { Alert, Card, Spinner, Text } from '@ds'
import { apiGet } from './api.ts'
import { FirmwareUpdateAlert } from './licenses/firmware.tsx'
import { firmwareSummary } from './licenses/firmwareSummary.ts'
import type { License, LicenseStatus } from './licenses/types.ts'

type Stat = { label: string; value: number }

export function DashboardPage() {
  const [licenses, setLicenses] = useState<License[] | undefined>()
  const [error, setError] = useState<string>()

  useEffect(() => {
    apiGet('/licenses/')
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        setLicenses((await response.json()) as License[])
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
  }, [])

  if (error) {
    return <Alert tone="danger">Could not load dashboard data ({error}).</Alert>
  }

  if (!licenses) {
    return <Spinner fullPage />
  }

  const countByStatus = (status: LicenseStatus) => licenses.filter((lic) => lic.status === status).length
  // Machines in service: active license, activated on a router.
  const machines = licenses.filter((lic) => lic.status === 'active' && lic.deviceId !== '')
  const firmware = firmwareSummary(machines)
  const stats: Stat[] = [
    { label: 'Total licenses', value: licenses.length },
    { label: 'Active', value: countByStatus('active') },
    { label: 'Unassigned', value: licenses.filter((lic) => !lic.ownerEmail).length },
    { label: 'Suspended / Revoked', value: countByStatus('suspended') + countByStatus('revoked') },
    { label: 'Machines needing update', value: firmware.behind + firmware.unknown },
  ]

  return (
    <div className="flex flex-col gap-6">
      <Text variant="display">Dashboard</Text>
      <FirmwareUpdateAlert rows={machines} scope="fleet" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        {stats.map((stat) => (
          <Card key={stat.label}>
            <Text variant="caption" muted>
              {stat.label.toUpperCase()}
            </Text>
            <div className="mt-1 font-heading text-xl font-medium text-accent">{stat.value}</div>
          </Card>
        ))}
      </div>
    </div>
  )
}
