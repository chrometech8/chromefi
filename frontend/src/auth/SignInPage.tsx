import { useState } from 'react'
import { Alert, Button, Text, TextField } from '@ds'
import { apiPost } from '../api.ts'
import type { AuthRoute } from '../useAuthRoute.ts'
import { AuthCard } from './AuthCard.tsx'

export type SignInPageProps = {
  navigate: (route: AuthRoute) => void
  refetch: () => void
}

export function SignInPage({ navigate, refetch }: SignInPageProps) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [rememberDevice, setRememberDevice] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string>()

  async function handleSubmit() {
    setSubmitting(true)
    setError(undefined)
    const response = await apiPost('/auth/login/', { email, password, remember_device: rememberDevice }).catch(
      () => null,
    )
    setSubmitting(false)

    if (!response) {
      setError('Network error. Please try again.')
      return
    }
    if (response.status === 401) {
      setError('Invalid email or password.')
      return
    }
    if (!response.ok) {
      setError('Something went wrong. Please try again.')
      return
    }
    refetch()
  }

  return (
    <AuthCard title="Sign In" subtitle="Welcome back!">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          void handleSubmit()
        }}
      >
        <TextField label="Email" kind="email" autoComplete="email" value={email} onChange={setEmail} />
        <TextField
          label="Password"
          kind="password"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
          labelExtra={
            <button
              type="button"
              className="cursor-pointer border-none bg-transparent p-0 text-sm font-medium text-accent"
              onClick={() => navigate('forgot-password')}
            >
              Forgot password?
            </button>
          }
        />
        <label className="flex items-center gap-2 text-sm text-text">
          <input type="checkbox" checked={rememberDevice} onChange={(event) => setRememberDevice(event.target.checked)} />
          Remember this device
        </label>

        {error && <Alert tone="danger">{error}</Alert>}

        <Button submit loading={submitting} disabled={!email || !password}>
          Sign In
        </Button>
      </form>

      <Text variant="caption" muted>
        Don&apos;t have an account?{' '}
        <button
          type="button"
          className="cursor-pointer border-none bg-transparent p-0 font-medium text-accent"
          onClick={() => navigate('signup')}
        >
          Sign Up
        </button>
      </Text>
    </AuthCard>
  )
}
