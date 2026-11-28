import { expect, test } from '@playwright/test'

// One real end-to-end flow, not a placeholder: a brand-new member signs up
// through the actual UI (backend's signup_user() logs them in immediately,
// no email verification step) and should land on their dashboard. Covers
// frontend + backend + db wired together correctly, which none of the
// other CI jobs (unit tests, lint) actually exercise.
test('a new member can sign up and reach their dashboard', async ({ page }) => {
  // Self-signup is restricted to @chromedia.com addresses (see
  // backend/accounts/services.py's ALLOWED_EMAIL_DOMAIN).
  const email = `e2e-${Date.now()}@chromedia.com`

  await page.goto('/signup')

  await page.getByLabel('Full name').fill('E2E Smoke Test')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill('e2e-test-password-123')
  await page.getByLabel('Confirm password').fill('e2e-test-password-123')
  await page.getByRole('button', { name: 'Create account' }).click()

  await expect(page.getByText('Your licenses')).toBeVisible()
})
