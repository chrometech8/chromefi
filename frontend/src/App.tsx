import { useState, type ReactNode } from 'react'
import { Alert, Button, Spinner } from '@ds'
import { AppShell } from './AppShell.tsx'
import { ForgotPasswordPage } from './auth/ForgotPasswordPage.tsx'
import { ResetPasswordPage } from './auth/ResetPasswordPage.tsx'
import { SignInPage } from './auth/SignInPage.tsx'
import { SignUpPage } from './auth/SignUpPage.tsx'
import { DashboardPage } from './DashboardPage.tsx'
import { DownloadsPage } from './downloads/DownloadsPage.tsx'
import { ImagesPage } from './downloads/ImagesPage.tsx'
import { LicenseOffersPage } from './licenses/LicenseOffersPage.tsx'
import { PurchaseLicensePage } from './payments/PurchaseLicensePage.tsx'
import { LicenseTransferLogsPage } from './licenses/LicenseTransferLogsPage.tsx'
import { LicensesPage } from './licenses/LicensesPage.tsx'
import { MyLicensesPage } from './licenses/MyLicensesPage.tsx'
import { MyTransferOffersPage } from './licenses/MyTransferOffersPage.tsx'
import { MachinesActivePage } from './MachinesActivePage.tsx'
import { MachinesPage } from './MachinesPage.tsx'
import { MachinesTrialPage } from './MachinesTrialPage.tsx'
import { MemberDashboardPage } from './MemberDashboardPage.tsx'
import { MembersPage } from './members/MembersPage.tsx'
import type { ViewKey } from './navItems.tsx'
import { SettingsPage } from './SettingsPage.tsx'
import { TvPage } from './tv/TvPage.tsx'
import { apiPost } from './api.ts'
import { useAuthRoute } from './useAuthRoute.ts'
import { useAuthSession } from './useAuthSession.ts'
import { useViewRoute } from './useViewRoute.ts'

const ADMIN_ONLY_VIEWS = new Set<ViewKey>([
  'members',
  'images-comfast-ew71',
  'images-esp32',
  'images-flasher',
  'images-comfast-ew71-stock',
  'machines-active',
  'machines-trial',
])
const TECHNICIAN_ONLY_VIEWS = new Set<ViewKey>(['downloads-comfast-ew71-stock'])
const MEMBER_ONLY_VIEWS = new Set<ViewKey>([
  'downloads-comfast-ew71',
  'downloads-esp32',
  'downloads-flasher',
  'machines',
  'purchase-license',
])

function App() {
  const { session, refetch } = useAuthSession()
  const [authRoute, navigateAuth] = useAuthRoute()
  const [view, navigateView] = useViewRoute()
  const [signingOut, setSigningOut] = useState(false)
  const [signOutFailed, setSignOutFailed] = useState(false)
  const [stoppingImpersonation, setStoppingImpersonation] = useState(false)

  async function signOut() {
    setSigningOut(true)
    setSignOutFailed(false)
    const response = await apiPost('/auth/logout/').catch(() => null)
    if (response && (response.ok || response.status === 401)) {
      refetch()
      return
    }
    setSigningOut(false)
    setSignOutFailed(true)
  }

  async function stopImpersonating() {
    setStoppingImpersonation(true)
    await apiPost('/auth/stop-impersonating/').catch(() => null)
    setStoppingImpersonation(false)
    refetch()
  }

  // Reachable regardless of session state -- it's a self-contained,
  // token-based form (the link comes from an email, not from being signed
  // in), so it doesn't wait on or care about the session check below.
  if (authRoute === 'reset-password') {
    return (
      <div className="flex flex-1 flex-col">
        <ResetPasswordPage navigate={navigateAuth} />
      </div>
    )
  }

  switch (session.status) {
    case 'loading':
      return (
        <div className="centered-shell">
          <main className="flex flex-1 items-center justify-center">
            <Spinner />
          </main>
        </div>
      )
    case 'unreachable':
      return (
        <div className="centered-shell">
          <main className="flex flex-1 items-center justify-center p-6">
            <div className="flex w-full max-w-[26rem] flex-col items-center gap-4">
              <Alert tone="danger">ChromeFi Manager could not reach its server ({session.message}). Try again in a moment.</Alert>
              <Button variant="secondary" onPress={refetch}>
                Try again
              </Button>
            </div>
          </main>
        </div>
      )
    case 'anonymous':
      return (
        <div className="flex flex-1 flex-col">
          {authRoute === 'signup' ? (
            <SignUpPage navigate={navigateAuth} refetch={refetch} />
          ) : authRoute === 'forgot-password' ? (
            <ForgotPasswordPage navigate={navigateAuth} />
          ) : (
            <SignInPage navigate={navigateAuth} refetch={refetch} />
          )}
        </div>
      )
    case 'authenticated': {
      const isAdmin = session.user.role === 'admin'
      const isTechnician = session.user.role === 'technician'

      const knownViews: ViewKey[] = [
        'dashboard',
        'licenses',
        'license-transfer-logs',
        'license-offers',
        'purchase-license',
        'machines',
        'machines-active',
        'machines-trial',
        'members',
        'settings',
        'images-comfast-ew71',
        'downloads-comfast-ew71',
        'images-esp32',
        'downloads-esp32',
        'images-flasher',
        'downloads-flasher',
        'images-comfast-ew71-stock',
        'downloads-comfast-ew71-stock',
        'tv',
      ]
      // A member account can't navigate to an admin-only view through the
      // sidebar (it's hidden there too), but nothing stops them from typing
      // the URL directly -- fall back to dashboard instead of rendering a
      // page whose API calls would just 403 (and the same in reverse for a
      // member-only view like Downloads, which an admin has no reason to
      // use -- Images already covers everything it shows).
      const activeView =
        knownViews.includes(view) &&
        (isAdmin || !ADMIN_ONLY_VIEWS.has(view)) &&
        (!isAdmin || !MEMBER_ONLY_VIEWS.has(view)) &&
        (isTechnician || !TECHNICIAN_ONLY_VIEWS.has(view))
          ? view
          : 'dashboard'
      const pages: Record<ViewKey, ReactNode> = {
        dashboard: isAdmin ? <DashboardPage /> : <MemberDashboardPage user={session.user} onNavigate={navigateView} />,
        licenses: isAdmin ? <LicensesPage /> : <MyLicensesPage />,
        'license-transfer-logs': <LicenseTransferLogsPage />,
        // Same nav label, different thing per role: admins manage pricing
        // plans here (LicenseOffer); a member instead sees incoming
        // license-transfer offers awaiting their Accept/Decline
        // (LicenseTransferOffer -- an unrelated model, see MyTransferOffersPage).
        'license-offers': isAdmin ? <LicenseOffersPage /> : <MyTransferOffersPage />,
        'purchase-license': <PurchaseLicensePage user={session.user} />,
        machines: <MachinesPage />,
        'machines-active': <MachinesActivePage />,
        'machines-trial': <MachinesTrialPage />,
        members: <MembersPage currentUserEmail={session.user.email} onImpersonated={refetch} />,
        settings: <SettingsPage user={session.user} />,
        'images-comfast-ew71': <ImagesPage deviceModel="comfast_ew71" />,
        'downloads-comfast-ew71': <DownloadsPage deviceModel="comfast_ew71" />,
        'images-esp32': <ImagesPage deviceModel="esp32" />,
        'downloads-esp32': <DownloadsPage deviceModel="esp32" />,
        'images-flasher': <ImagesPage deviceModel="flasher" />,
        'downloads-flasher': <DownloadsPage deviceModel="flasher" />,
        // COMFAST's stock image: admins manage it under Images, technicians
        // see it under Downloads; members never do (the backend enforces it).
        'images-comfast-ew71-stock': <ImagesPage deviceModel="comfast_ew71_stock" />,
        'downloads-comfast-ew71-stock': <DownloadsPage deviceModel="comfast_ew71_stock" />,
        tv: <TvPage />,
      }

      return (
        <AppShell
          view={activeView}
          onNavigate={navigateView}
          user={session.user}
          signingOut={signingOut}
          onSignOut={() => void signOut()}
          impersonatedBy={session.impersonatedBy}
          stoppingImpersonation={stoppingImpersonation}
          onStopImpersonating={() => void stopImpersonating()}
        >
          {signOutFailed && (
            <div className="px-6 pt-4">
              <Alert tone="danger">Sign-out did not complete. Please try again.</Alert>
            </div>
          )}
          {pages[activeView]}
        </AppShell>
      )
    }
  }
}

export default App
