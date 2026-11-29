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
  const [distributorQty, setDistributorQty] = useState(user.isDistributor ? 1 : DISTRIBUTOR_ENTRY_QUANTITY)

  const [history, setHistory] = useState<LicensePurchase[] | undefined>()
  const [pendingResult, setPendingResult] = useState<LicensePurchase>()
  const [polling, setPolling] = useState(false)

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
      return { tier, label: 'Regular', quantity: regularQty, unitPricePhp: REGULAR_UNIT_PRICE, totalPhp: REGULAR_UNIT_PRICE * regularQty }
    }
    if (tier === 'bundled') {
      const unitPrice = BUNDLED_OPTIONS[bundledQty]
      return { tier, label: `Bundled (${bundledQty} pcs)`, quantity: bundledQty, unitPricePhp: unitPrice, totalPhp: unitPrice * bundledQty }
    }
    if (user.isDistributor) {
      return {
        tier,
        label: 'Distributor',
        quantity: distributorQty,
        unitPricePhp: DISTRIBUTOR_REPEAT_UNIT_PRICE,
        totalPhp: DISTRIBUTOR_REPEAT_UNIT_PRICE * distributorQty,
      }
    }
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

  return (
    <div className="flex flex-col gap-6">
      <Text variant="display">Purchase License</Text>
      <Text variant="caption" muted>
        Buy license keys for your ChromeFi PisoWifi routers. Paid through Xendit -- keys are issued to your account
        automatically the moment payment is confirmed.
      </Text>

      {polling && (
        <Alert tone="info">
          <div className="flex items-center gap-2">
            <Spinner />
            Confirming your payment with Xendit...
          </div>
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

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card padding="lg">
          <div className="flex flex-col gap-4">
            <div>
              <Text variant="title">Regular</Text>
              <Text variant="caption" muted>
                Standard license keys, any quantity.
              </Text>
            </div>
            <Text variant="display">{formatPeso(REGULAR_UNIT_PRICE)}</Text>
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
            <Text variant="body">Total: {formatPeso(REGULAR_UNIT_PRICE * regularQty)}</Text>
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

        <Card padding="lg">
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <Text variant="title">Distributor</Text>
              {user.isDistributor && <Badge tone="success">Active</Badge>}
            </div>
            {user.isDistributor ? (
              <>
                <Text variant="caption" muted>
                  Your discounted distributor rate applies to every purchase.
                </Text>
                <Text variant="display">{formatPeso(DISTRIBUTOR_REPEAT_UNIT_PRICE)}</Text>
                <Text variant="caption" muted>
                  per license key
                </Text>
                <div className="flex flex-col gap-1">
                  <label htmlFor="distributor-qty" className="text-sm font-medium text-text-heading">
                    Quantity
                  </label>
                  <input
                    id="distributor-qty"
                    type="number"
                    min={1}
                    max={200}
                    value={distributorQty}
                    onChange={(event) => setDistributorQty(Math.max(1, Math.min(200, Number(event.target.value) || 1)))}
                    className="rounded-md border border-border bg-bg px-3 py-2 text-sm text-text-heading outline-none focus:border-accent"
                  />
                </div>
                <Text variant="body">Total: {formatPeso(DISTRIBUTOR_REPEAT_UNIT_PRICE * distributorQty)}</Text>
              </>
            ) : (
              <>
                <Text variant="caption" muted>
                  One-time entry package. Every purchase after this one gets the discounted {formatPeso(DISTRIBUTOR_REPEAT_UNIT_PRICE)}
                  /key distributor rate.
                </Text>
                <Text variant="display">{formatPeso(DISTRIBUTOR_ENTRY_TOTAL)}</Text>
                <Text variant="caption" muted>
                  one-time -- {DISTRIBUTOR_ENTRY_QUANTITY} license keys
                </Text>
              </>
            )}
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
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  )
}
