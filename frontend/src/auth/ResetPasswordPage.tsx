import { useMemo, useState } from 'react'
import { Alert, Button, TextField } from '@ds'
import { apiPost } from '../api.ts'
import type { AuthRoute } from '../useAuthRoute.ts'
import { AuthCard } from './AuthCard.tsx'

export type ResetPasswordPageProps = {
  navigate: (route: AuthRoute) => void
}

export function ResetPasswordPage({ navigate }: ResetPasswordPageProps) {
  const { uid, token } = useMemo(() => {
    const params = new URLSearchParams(window.location.search)
    return { uid: params.get('uid') ?? '', token: params.get('token') ?? '' }
  }, [])

  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string>()
  const [done, setDone] = useState(false)

  if (!uid || !token) {
    return (
      <AuthCard title="Reset Password" subtitle="Invalid link">
        <Alert tone="danger">This reset link is missing required information. Request a new one.</Alert>
        <Button variant="secondary" onPress={() => navigate('forgot-password')}>
          Request a new link
        </Button>
      </AuthCard>
    )
  }

  if (done) {
    return (
      <AuthCard title="Reset Password" subtitle="Your password has been updated">
        <Button onPress={() => navigate('login')}>Sign In</Button>
      </AuthCard>
    )
  }

  async function handleSubmit() {
    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters.')
      return
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    setSubmitting(true)
    setError(undefined)
    const response = await apiPost('/auth/password-reset/confirm/', {
      uid,
      token,
      new_password: newPassword,
    }).catch(() => null)
    setSubmitting(false)

    if (!response || !response.ok) {
      setError('This reset link is invalid or has expired. Request a new one.')
      return
    }
    setDone(true)
  }

  return (
    <AuthCard title="Reset Password" subtitle="Choose a new password">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          void handleSubmit()
        }}
      >
        <TextField label="New password" kind="password" autoComplete="new-password" value={newPassword} onChange={setNewPassword} />
        <TextField
          label="Confirm new password"
          kind="password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={setConfirmPassword}
        />
        {error && <Alert tone="danger">{error}</Alert>}
        <Button submit loading={submitting} disabled={!newPassword || !confirmPassword}>
          Reset password
        </Button>
      </form>
    </AuthCard>
  )
}
