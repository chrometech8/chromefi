import { useEffect, useState } from 'react'
import { Alert, Badge, Button, Card, Spinner, Text } from '@ds'
import { apiGet, apiPost } from '../api.ts'
import type { SessionUser } from '../useAuthSession.ts'
import { formatPeso, type CartLine, type LicensePurchase, type PurchaseTier } from './types.ts'

// Mirrors backend/payments/pricing.py -- a preview only. The backend
// always recomputes the real price from the buyer's own distributor
// status and the requested tier/quantity, so a tampered preview here can
// never change what actually gets charged.
const REGULAR_UNIT_PRICE = 500
const BUNDLED_OPTIONS: Record<10 | 20, number> = { 10: 450, 20: 400 }
const DISTRIBUTOR_ENTRY_QUANTITY = 40
const DISTRIBUTOR_ENTRY_TOTAL = 15000
const DISTRIBUTOR_REPEAT_UNIT_PRICE = 350

const SESSION_STORAGE_KEY = 'chromefi-manager-pending-purchase-ref'
const POLL_INTERVAL_MS = 3000
const POLL_MAX_ATTEMPTS = 40

function returnUrl(outcome: 'success' | 'failure'): string {
  const url = new URL(window.location.href)
  url.searchParams.set('checkout_return', outcome)
  return url.toString()
}

async function startCheckout(tier: PurchaseTier, quantity: number): Promise<LicensePurchase> {
  const response = await apiPost('/payments/checkout/', {
    tier,
    quantity,
    success_return_url: returnUrl('success'),
    failure_return_url: returnUrl('failure'),
  })
  if (!response.ok) {
    const detail = await response
      .json()
      .then((data: unknown) => (typeof data === 'object' && data && 'detail' in data ? (data as { detail?: unknown }).detail : undefined))
      .catch(() => undefined)
    throw new Error(typeof detail === 'string' ? detail : 'Could not start checkout. Please try again.')
  }
  return (await response.json()) as LicensePurchase
}

function goToCheckout(purchase: LicensePurchase) {
  window.sessionStorage.setItem(SESSION_STORAGE_KEY, purchase.referenceId)
  window.location.href = purchase.checkoutUrl
}

export function PurchaseLicensePage({ user }: { user: SessionUser }) {
  const [error, setError] = useState<string>()
  const [busyTier, setBusyTier] = useState<PurchaseTier>()
  const [cart, setCart] = useState<CartLine>()

  const [regularQty, setRegularQty] = useState(1)
  const [bundledQty, setBundledQty] = useState<10 | 20>(10)
  const regularUnitPrice = user.isDistributor ? DISTRIBUTOR_REPEAT_UNIT_PRICE : REGULAR_UNIT_PRICE

  const [history, setHistory] = useState<LicensePurchase[] | undefined>()
  const [pendingResult, setPendingResult] = useState<LicensePurchase>()
  const [polling, setPolling] = useState(false)
  const [pollTimedOut, setPollTimedOut] = useState(false)
  const [checkingRef, setCheckingRef] = useState<string>()

  function loadHistory() {
    apiGet('/payments/mine/')
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        setHistory((await response.json()) as LicensePurchase[])
      })
      .catch(() => undefined)
  }

  useEffect(loadHistory, [])

  // Returning from Xendit -- poll the one reference we stashed before
  // redirecting away, since the webhook (the actual source of truth) can
  // land slightly after the browser does.
  useEffect(() => {
    const pendingRef = window.sessionStorage.getItem(SESSION_STORAGE_KEY)
    if (!pendingRef) return

    let attempts = 0
    let cancelled = false
    setPolling(true)

    async function poll() {
      attempts += 1
      const response = await apiGet(`/payments/checkout/${pendingRef}/`).catch(() => null)
      if (cancelled) return
      if (response?.ok) {
        const purchase = (await response.json()) as LicensePurchase
        if (purchase.status !== 'pending') {
          setPendingResult(purchase)
          setPolling(false)
          window.sessionStorage.removeItem(SESSION_STORAGE_KEY)
          loadHistory()
          return
        }
      }
      if (attempts >= POLL_MAX_ATTEMPTS) {
        setPolling(false)
        setPollTimedOut(true)
        window.sessionStorage.removeItem(SESSION_STORAGE_KEY)
        return
      }
      setTimeout(() => void poll(), POLL_INTERVAL_MS)
    }

    void poll()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once on mount only
  }, [])

  function lineFor(tier: PurchaseTier): CartLine {
    if (tier === 'regular') {
      return {
        tier,
        label: 'Regular',
        quantity: regularQty,
        unitPricePhp: regularUnitPrice,
        totalPhp: regularUnitPrice * regularQty,
      }
    }
    if (tier === 'bundled') {
      const unitPrice = BUNDLED_OPTIONS[bundledQty]
      return { tier, label: `Bundled (${bundledQty} pcs)`, quantity: bundledQty, unitPricePhp: unitPrice, totalPhp: unitPrice * bundledQty }
    }
    // Distributor tier is only ever offered to an account that isn't a
    // distributor yet -- once promoted, the Regular card above already
    // carries the same discounted rate on any quantity, so there's
    // nothing left for this tier to offer (see pricing.py's own reasoning).
    return {
      tier,
      label: `Distributor (entry, ${DISTRIBUTOR_ENTRY_QUANTITY} pcs)`,
      quantity: DISTRIBUTOR_ENTRY_QUANTITY,
      unitPricePhp: DISTRIBUTOR_ENTRY_TOTAL / DISTRIBUTOR_ENTRY_QUANTITY,
      totalPhp: DISTRIBUTOR_ENTRY_TOTAL,
    }
  }

  async function handleBuyNow(tier: PurchaseTier) {
    setError(undefined)
    setBusyTier(tier)
    const line = lineFor(tier)
    try {
      const purchase = await startCheckout(line.tier, line.quantity)
      goToCheckout(purchase)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusyTier(undefined)
    }
  }

  function handleAddToCart(tier: PurchaseTier) {
    setError(undefined)
    setCart(lineFor(tier))
  }

  async function handleCheckoutCart() {
    if (!cart) return
    setError(undefined)
    setBusyTier(cart.tier)
    try {
      const purchase = await startCheckout(cart.tier, cart.quantity)
      goToCheckout(purchase)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusyTier(undefined)
    }
  }

  // Manual re-check for any pending row in Purchase History, not just the
  // one this tab happened to redirect through -- the backend resolves a
  // pending purchase to expired here too if its invoice window has passed
  // with no paid webhook ever landing (payments.services.reconcile_if_expired),
  // so this is also the way out of a purchase that would otherwise look
  // stuck forever if a webhook delivery was ever missed.
  async function handleCheckStatus(referenceId: string) {
    setCheckingRef(referenceId)
    const response = await apiGet(`/payments/checkout/${referenceId}/`).catch(() => null)
    setCheckingRef(undefined)
    if (!response?.ok) return
    const purchase = (await response.json()) as LicensePurchase
    setHistory((current) => current?.map((item) => (item.referenceId === referenceId ? purchase : item)))
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-3">
        <Text variant="display">Purchase License</Text>
        <Badge tone={user.isDistributor ? 'success' : 'neutral'}>{user.isDistributor ? 'Distributor Account' : 'Regular Account'}</Badge>
      </div>
      <Text variant="caption" muted>
        Buy license keys for your ChromeFi PisoWifi routers. Paid through Xendit -- keys are issued to your account
        automatically the moment payment is confirmed.
        {!user.isDistributor && ' Purchase the Distributor package once and every future purchase gets the discounted rate.'}
      </Text>

      {polling && (
        <Alert tone="info">
          <div className="flex items-center gap-2">
            <Spinner />
            Confirming your payment with Xendit...
          </div>
        </Alert>
      )}
      {pollTimedOut && (
        <Alert tone="warning">
          Still waiting on a final answer from Xendit -- this can happen if the payment is taking longer than usual.
          Your purchase is in Purchase History below as "pending"; use its Check Status button any time, it'll update
          automatically once Xendit confirms (or expires on its own after 30 minutes with no payment).
        </Alert>
      )}
      {pendingResult?.status === 'paid' && (
        <Alert tone="success">
          Payment confirmed! {pendingResult.issuedLicenseKeys.length} license key(s) issued: {pendingResult.issuedLicenseKeys.join(', ')}
        </Alert>
      )}
      {pendingResult && pendingResult.status !== 'paid' && (
        <Alert tone="danger">Payment {pendingResult.status} -- nothing was charged for this attempt. You can try again below.</Alert>
      )}
      {error && <Alert tone="danger">{error}</Alert>}

      <div className={`grid grid-cols-1 gap-6 ${user.isDistributor ? 'lg:grid-cols-2' : 'lg:grid-cols-3'}`}>
        <Card padding="lg">
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <Text variant="title">Regular</Text>
              {user.isDistributor && <Badge tone="success">Distributor rate</Badge>}
            </div>
            <Text variant="caption" muted>
              Standard license keys, any quantity.
            </Text>
            {user.isDistributor && (
              <Text variant="caption" muted>
                <span className="text-text line-through">{formatPeso(REGULAR_UNIT_PRICE)}</span> -- your distributor
                rate applies automatically.
              </Text>
            )}
            <Text variant="display">{formatPeso(regularUnitPrice)}</Text>
            <Text variant="caption" muted>
              per license key
            </Text>
            <div className="flex flex-col gap-1">
              <label htmlFor="regular-qty" className="text-sm font-medium text-text-heading">
                Quantity
              </label>
              <input
                id="regular-qty"
                type="number"
                min={1}
                max={200}
                value={regularQty}
                onChange={(event) => setRegularQty(Math.max(1, Math.min(200, Number(event.target.value) || 1)))}
                className="rounded-md border border-border bg-bg px-3 py-2 text-sm text-text-heading outline-none focus:border-accent"
              />
            </div>
            <Text variant="body">Total: {formatPeso(regularUnitPrice * regularQty)}</Text>
            <div className="flex flex-col gap-2">
              <Button onPress={() => void handleBuyNow('regular')} loading={busyTier === 'regular'}>
                Buy License
              </Button>
              <Button variant="secondary" onPress={() => handleAddToCart('regular')}>
                Add to Cart
              </Button>
            </div>
          </div>
        </Card>

        <Card padding="lg">
          <div className="flex flex-col gap-4">
            <div>
              <Text variant="title">Bundled</Text>
              <Text variant="caption" muted>
                Buy in bulk at a lower per-key price.
              </Text>
            </div>
            <div className="flex flex-col gap-2">
              {([10, 20] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setBundledQty(option)}
                  className={`rounded-md border px-3 py-2 text-left text-sm transition-colors ${
                    bundledQty === option ? 'border-accent bg-accent-bg text-text-heading' : 'border-border text-text hover:border-accent'
                  }`}
                >
                  <span className="font-semibold">{option} pcs</span> -- {formatPeso(BUNDLED_OPTIONS[option])}/pc (
                  {formatPeso(BUNDLED_OPTIONS[option] * option)} total)
                </button>
              ))}
            </div>
            <Text variant="body">Total: {formatPeso(BUNDLED_OPTIONS[bundledQty] * bundledQty)}</Text>
            <div className="flex flex-col gap-2">
              <Button onPress={() => void handleBuyNow('bundled')} loading={busyTier === 'bundled'}>
                Buy License
              </Button>
              <Button variant="secondary" onPress={() => handleAddToCart('bundled')}>
                Add to Cart
              </Button>
            </div>
          </div>
        </Card>

        {!user.isDistributor && (
          <Card padding="lg">
            <div className="flex flex-col gap-4">
              <div>
                <Text variant="title">Distributor</Text>
                <Text variant="caption" muted>
                  One-time entry package. Every purchase after this one -- including through the Regular tier above --
                  gets the discounted {formatPeso(DISTRIBUTOR_REPEAT_UNIT_PRICE)}/key distributor rate for life.
                </Text>
              </div>
              <Text variant="display">{formatPeso(DISTRIBUTOR_ENTRY_TOTAL)}</Text>
              <Text variant="caption" muted>
                one-time -- {DISTRIBUTOR_ENTRY_QUANTITY} license keys
              </Text>
              <div className="flex flex-col gap-2">
                <Button onPress={() => void handleBuyNow('distributor')} loading={busyTier === 'distributor'}>
                  Buy License
                </Button>
                <Button variant="secondary" onPress={() => handleAddToCart('distributor')}>
                  Add to Cart
                </Button>
              </div>
            </div>
          </Card>
        )}
      </div>

      <Card padding="lg">
        <div className="flex flex-col gap-4">
          <Text variant="title">Cart</Text>
          {!cart && (
            <Text variant="caption" muted>
              Your cart is empty. Add a license tier above to check out.
            </Text>
          )}
          {cart && (
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between rounded-md border border-border px-4 py-3">
                <div>
                  <Text variant="body">{cart.label}</Text>
                  <Text variant="caption" muted>
                    {cart.quantity} x {formatPeso(cart.unitPricePhp)}
                  </Text>
                </div>
                <div className="flex items-center gap-3">
                  <Text variant="body">{formatPeso(cart.totalPhp)}</Text>
                  <Button variant="danger" size="sm" onPress={() => setCart(undefined)}>
                    Remove
                  </Button>
                </div>
              </div>
              <div>
                <Button onPress={() => void handleCheckoutCart()} loading={busyTier === cart.tier}>
                  Checkout -- {formatPeso(cart.totalPhp)}
                </Button>
              </div>
            </div>
          )}
        </div>
      </Card>

      {history && history.length > 0 && (
        <Card padding="lg">
          <div className="flex flex-col gap-3">
            <Text variant="title">Purchase History</Text>
            {history.map((purchase) => (
              <div key={purchase.referenceId} className="flex items-center justify-between border-b border-border py-2 last:border-0">
                <div>
                  <Text variant="body">
                    {purchase.tier} x{purchase.quantity}
                  </Text>
                  <Text variant="caption" muted>
                    {new Date(purchase.createdAt).toLocaleString()}
                  </Text>
                </div>
                <div className="flex items-center gap-3">
                  <Text variant="body">{formatPeso(Number(purchase.totalPhp))}</Text>
                  <Badge
                    tone={purchase.status === 'paid' ? 'success' : purchase.status === 'pending' ? 'accent' : 'danger'}
                  >
                    {purchase.status}
                  </Badge>
                  {purchase.status === 'pending' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onPress={() => void handleCheckStatus(purchase.referenceId)}
                      loading={checkingRef === purchase.referenceId}
                    >
                      Check Status
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  )
}
