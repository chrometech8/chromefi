import { useEffect, useState } from 'react'
import { Alert, Card, Spinner, Text } from '@ds'
import { apiGet } from './api.ts'
import { FirmwareUpdateAlert } from './licenses/firmware.tsx'
import type { License } from './licenses/types.ts'
import type { SessionUser } from './useAuthSession.ts'

type Stat = { label: string; value: number }

export function MemberDashboardPage({ user }: { user: SessionUser }) {
  const [licenses, setLicenses] = useState<License[] | undefined>()
  const [error, setError] = useState<string>()

  useEffect(() => {
    apiGet('/licenses/mine/')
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

  // Same "Available"/"Used" reading as the License Keys/Machines pages
  // (see licenses/types.ts's memberLicenseStatus) -- a license not
  // currently active (suspended/expired/revoked) counts as neither.
  const stats: Stat[] = [
    { label: 'Your licenses', value: licenses.length },
    { label: 'Available', value: licenses.filter((l) => l.status === 'active' && l.deviceId === '').length },
    { label: 'Used', value: licenses.filter((l) => l.status === 'active' && l.deviceId !== '').length },
  ]

  return (
    <div className="flex flex-col gap-6">
      <Text variant="display">Welcome, {user.name || user.email}</Text>
      <FirmwareUpdateAlert rows={licenses.filter((l) => l.status === 'active' && l.deviceId !== '')} scope="mine" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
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
