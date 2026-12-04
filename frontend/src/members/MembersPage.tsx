import { useEffect, useState } from 'react'
import { Alert, Badge, Button, Card, Spinner, Table, Text, TextField, type TableColumn } from '@ds'
import { apiGet, apiPatch, apiPost } from '../api.ts'
import { ROLES, type Member, type MemberLicenseStats, type Role } from './types.ts'

const roleTone: Record<Role, 'accent' | 'neutral'> = { admin: 'accent', member: 'neutral', technician: 'accent' }

type FormState = { name: string; email: string; role: Role }

const emptyForm: FormState = { name: '', email: '', role: 'member' }

function StatsRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between gap-4 text-sm">
      <span className="text-text">{label}</span>
      <span className="font-medium text-text-heading">{value}</span>
    </div>
  )
}

export function MembersPage({
  currentUserEmail,
  onImpersonated,
}: {
  currentUserEmail: string
  onImpersonated: () => void
}) {
  const [members, setMembers] = useState<Member[] | undefined>()
  const [error, setError] = useState<string>()
  const [form, setForm] = useState<FormState>(emptyForm)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string>()
  const [busyId, setBusyId] = useState<number | null>(null)
  const [expandedId, setExpandedId] = useState<number | null>(null)
  const [stats, setStats] = useState<Record<number, MemberLicenseStats | 'loading' | 'error'>>({})
  const [impersonatingId, setImpersonatingId] = useState<number | null>(null)

  function load() {
    apiGet('/members/')
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        setMembers((await response.json()) as Member[])
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
  }

  useEffect(load, [])

  async function handleInvite() {
    setSubmitting(true)
    setFormError(undefined)
    const response = await apiPost('/members/', form).catch(() => null)
    setSubmitting(false)

    if (!response) {
      setFormError('Could not reach the server.')
      return
    }
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null)
      const detail = typeof body === 'object' && body !== null && 'detail' in body ? String(body.detail) : undefined
      setFormError(detail ?? 'Check the fields and try again.')
      return
    }
    setForm(emptyForm)
    load()
  }

  async function handleRoleChange(member: Member, role: Role) {
    setBusyId(member.id)
    const response = await apiPatch(`/members/${member.id}/`, { role }).catch(() => null)
    setBusyId(null)
    if (response?.ok) load()
  }

  async function handleToggleActive(member: Member) {
    setBusyId(member.id)
    const response = await apiPatch(`/members/${member.id}/status/`, { is_active: !member.isActive }).catch(() => null)
    setBusyId(null)
    if (response?.ok) {
      load()
      return
    }
    const body: unknown = await response?.json().catch(() => null)
    const detail = typeof body === 'object' && body !== null && 'detail' in body ? String(body.detail) : undefined
    setError(detail ?? "Couldn't update that member's status.")
  }

  async function handleToggleDistributor(member: Member) {
    setBusyId(member.id)
    const response = await apiPatch(`/members/${member.id}/distributor/`, { is_distributor: !member.isDistributor }).catch(
      () => null,
    )
    setBusyId(null)
    if (response?.ok) load()
  }

  function toggleExpanded(member: Member) {
    const next = expandedId === member.id ? null : member.id
    setExpandedId(next)
    if (next !== null && !(next in stats)) {
      setStats((prev) => ({ ...prev, [next]: 'loading' }))
      apiGet(`/members/${next}/license-stats/`)
        .then(async (response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const data = (await response.json()) as MemberLicenseStats
          setStats((prev) => ({ ...prev, [next]: data }))
        })
        .catch(() => setStats((prev) => ({ ...prev, [next]: 'error' })))
    }
  }

  async function handleImpersonate(member: Member) {
    setImpersonatingId(member.id)
    const response = await apiPost(`/members/${member.id}/impersonate/`).catch(() => null)
    if (response?.ok) {
      onImpersonated()
      return
    }
    setImpersonatingId(null)
    const body: unknown = await response?.json().catch(() => null)
    const detail = typeof body === 'object' && body !== null && 'detail' in body ? String(body.detail) : undefined
    setError(detail ?? "Couldn't log in as that account.")
  }

  const columns: TableColumn<Member>[] = [
    {
      key: 'name',
      header: 'Name',
      wrap: true,
      render: (m) => {
        const rowStats = stats[m.id]
        return (
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => toggleExpanded(m)}
              className="flex items-center gap-1.5 text-left hover:underline"
            >
              <span className={`inline-block transition-transform ${expandedId === m.id ? 'rotate-90' : ''}`}>›</span>
              {m.name || '—'}
            </button>
            {expandedId === m.id && (
              <div className="flex max-w-xs flex-col gap-1 rounded-md border border-border bg-bg px-3 py-2">
                {rowStats === undefined || rowStats === 'loading' ? (
                  <Spinner />
                ) : rowStats === 'error' ? (
                  <Text variant="caption" muted>
                    Could not load license stats.
                  </Text>
                ) : (
                  <>
                    <StatsRow label="License available" value={rowStats.licenseAvailable} />
                    <StatsRow label="License used" value={rowStats.licenseUsed} />
                    <StatsRow label="Total machines active" value={rowStats.totalMachinesActive} />
                    <StatsRow label="Total trial machines activated" value={rowStats.trialMachinesActivated} />
                    <StatsRow label="Total trial machines expired" value={rowStats.trialMachinesExpired} />
                  </>
                )}
              </div>
            )}
          </div>
        )
      },
    },
    { key: 'email', header: 'Email' },
    {
      key: 'role',
      header: 'Role',
      render: (m) => (
        <div className="flex items-center gap-1.5">
          <Badge tone={roleTone[m.role]}>{m.role}</Badge>
          {m.isDistributor && <Badge tone="accent">distributor</Badge>}
        </div>
      ),
    },
    {
      key: 'hasSetPassword',
      header: 'Status',
      render: (m) => {
        if (!m.isActive) return <Badge tone="danger">Blocked</Badge>
        return <Badge tone={m.hasSetPassword ? 'success' : 'warning'}>{m.hasSetPassword ? 'Active' : 'Invite pending'}</Badge>
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      srOnly: true,
      render: (m) => {
        const isSelf = m.email === currentUserEmail
        return (
          <div className="flex items-center justify-end gap-2">
            <select
              value={m.role}
              onChange={(event) => void handleRoleChange(m, event.target.value as Role)}
              disabled={busyId === m.id}
              className="rounded-md border border-border bg-bg px-2 py-1 text-sm text-text-heading outline-none focus:border-accent"
            >
              {ROLES.map((role) => (
                <option key={role} value={role}>
                  {role}
                </option>
              ))}
            </select>
            {m.role === 'member' && (
              <Button
                variant="secondary"
                size="sm"
                disabled={busyId === m.id}
                onPress={() => void handleToggleDistributor(m)}
              >
                {m.isDistributor ? 'Revoke distributor' : 'Promote to distributor'}
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              disabled={m.role === 'admin' || isSelf || !m.isActive || impersonatingId !== null}
              loading={impersonatingId === m.id}
              title={
                m.role === 'admin'
                  ? "Can't log in as another admin."
                  : isSelf
                    ? "That's you."
                    : !m.isActive
                      ? "Can't log in as a blocked account."
                      : undefined
              }
              onPress={() => void handleImpersonate(m)}
            >
              Login as user
            </Button>
            <Button
              variant={m.isActive ? 'danger' : 'secondary'}
              size="sm"
              disabled={busyId === m.id}
              onPress={() => void handleToggleActive(m)}
            >
              {m.isActive ? 'Block' : 'Unblock'}
            </Button>
          </div>
        )
      },
    },
  ]

  return (
    <div className="flex flex-col gap-6">
      <Text variant="display">Members</Text>

      <Card padding="lg">
        <div className="flex flex-col gap-4">
          <Text variant="title">Invite a member</Text>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <TextField label="Name" value={form.name} onChange={(v) => setForm({ ...form, name: v })} />
            <TextField label="Email" kind="email" value={form.email} onChange={(v) => setForm({ ...form, email: v })} hint="Must be @chromedia.com" />
            <div className="flex flex-col gap-1">
              <label htmlFor="invite-role" className="text-sm font-medium text-text-heading">
                Role
              </label>
              <select
                id="invite-role"
                value={form.role}
                onChange={(event) => setForm({ ...form, role: event.target.value as Role })}
                className="rounded-md border border-border bg-bg px-3 py-2 text-md text-text-heading outline-none focus:border-accent"
              >
                {ROLES.map((role) => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {formError && <Alert tone="danger">{formError}</Alert>}
          <div>
            <Button onPress={() => void handleInvite()} loading={submitting} disabled={!form.name || !form.email}>
              Send invite
            </Button>
          </div>
        </div>
      </Card>

      {error && <Alert tone="danger">Could not load members ({error}).</Alert>}
      {!members && !error && <Spinner fullPage />}

      {members && (
        <Card>
          <Table columns={columns} rows={members} getRowKey={(m) => String(m.id)} emptyMessage="No members yet." />
        </Card>
      )}
    </div>
  )
}
