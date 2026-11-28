import { useState } from 'react'
import { Alert, Button, Text, TextField } from '@ds'
import { apiPost } from '../api.ts'
import type { AuthRoute } from '../useAuthRoute.ts'
import { AuthCard } from './AuthCard.tsx'

export type SignUpPageProps = {
  navigate: (route: AuthRoute) => void
  refetch: () => void
}

export function SignUpPage({ navigate, refetch }: SignUpPageProps) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string>()

  const passwordTooShort = password.length > 0 && password.length < 8
  const passwordsMismatch = confirmPassword.length > 0 && password !== confirmPassword

  async function handleSubmit() {
    if (password.length < 8) {
      setError('Password must be at least 8 characters.')
      return
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    setSubmitting(true)
    setError(undefined)
    const response = await apiPost('/auth/signup/', { name, email, password }).catch(() => null)
    setSubmitting(false)

    if (!response) {
      setError('Network error. Please try again.')
      return
    }
    if (response.status === 409) {
      setError('This email is already registered.')
      return
    }
    if (!response.ok) {
      setError('Something went wrong. Please try again.')
      return
    }
    refetch()
  }

  return (
    <AuthCard title="Sign Up" subtitle="Create your account">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          void handleSubmit()
        }}
      >
        <TextField label="Full name" autoComplete="name" value={name} onChange={setName} />
        <TextField label="Email" kind="email" autoComplete="email" value={email} onChange={setEmail} />
        <TextField
          label="Password"
          kind="password"
          autoComplete="new-password"
          value={password}
          onChange={setPassword}
          hint={passwordTooShort ? undefined : 'At least 8 characters'}
          error={passwordTooShort ? 'Must be at least 8 characters' : undefined}
        />
        <TextField
          label="Confirm password"
          kind="password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={setConfirmPassword}
          error={passwordsMismatch ? 'Passwords do not match' : undefined}
        />

        {error && <Alert tone="danger">{error}</Alert>}

        <Button submit loading={submitting} disabled={!name || !email || !password || !confirmPassword}>
          Create account
        </Button>
      </form>

      <Text variant="caption" muted>
        Already have an account?{' '}
        <button
          type="button"
          className="cursor-pointer border-none bg-transparent p-0 font-medium text-accent"
          onClick={() => navigate('login')}
        >
          Sign In
        </button>
      </Text>
    </AuthCard>
  )
}
