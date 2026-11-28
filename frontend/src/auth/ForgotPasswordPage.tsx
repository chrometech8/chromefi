import { useState } from 'react'
import { Alert, Button, Text, TextField } from '@ds'
import { apiPost } from '../api.ts'
import type { AuthRoute } from '../useAuthRoute.ts'
import { AuthCard } from './AuthCard.tsx'

export type ForgotPasswordPageProps = {
  navigate: (route: AuthRoute) => void
}

export function ForgotPasswordPage({ navigate }: ForgotPasswordPageProps) {
  const [email, setEmail] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)

  async function handleSubmit() {
    setSubmitting(true)
    // Always shows the same generic confirmation regardless of the response
    // body, so this screen can never be used to tell whether an email is
    // registered (the backend itself replies identically either way).
    await apiPost('/auth/password-reset/request/', { email }).catch(() => null)
    setSubmitting(false)
    setSubmitted(true)
  }

  if (submitted) {
    return (
      <AuthCard title="Reset it" subtitle="Check your email">
        <Alert tone="info">If that email is registered, a reset link is on its way. It's valid for 30 minutes.</Alert>
        <Button variant="secondary" onPress={() => navigate('login')}>
          Back to Sign In
        </Button>
      </AuthCard>
    )
  }

  return (
    <AuthCard title="Reset it" subtitle="Enter your email and we'll send you a reset link">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          void handleSubmit()
        }}
      >
        <TextField label="Email" kind="email" autoComplete="email" value={email} onChange={setEmail} />
        <Button submit loading={submitting} disabled={!email}>
          Send reset link
        </Button>
      </form>

      <Text variant="caption" muted>
        <button
          type="button"
          className="cursor-pointer border-none bg-transparent p-0 font-medium text-accent"
          onClick={() => navigate('login')}
        >
          Back to Sign In
        </button>
      </Text>
    </AuthCard>
  )
}
