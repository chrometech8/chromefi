"""Server-side authoritative pricing for the three license-purchase tiers
shown on the member-facing Purchase License page. Deliberately NOT backed
by an admin-editable model (unlike licenses.models.LicenseOffer) -- these
three tiers are a fixed, specific business offer, not a pricing plan an
admin is expected to tweak day to day. The frontend mirrors these same
numbers for its price preview, but this module is what the backend
actually recomputes and charges on checkout -- a tampered frontend price
can never change what gets charged (same reasoning ChromeTAB's own
payments.py uses for its own license tiers)."""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal

from rest_framework.exceptions import ValidationError

TIER_REGULAR = "regular"
TIER_BUNDLED = "bundled"
TIER_DISTRIBUTOR = "distributor"

TIERS = (TIER_REGULAR, TIER_BUNDLED, TIER_DISTRIBUTOR)

REGULAR_UNIT_PRICE = Decimal(500)
REGULAR_MAX_QUANTITY = 200

# Bundled is sold only as these two fixed pack sizes, not an arbitrary
# quantity -- the per-unit price only applies to the exact pack size.
BUNDLED_OPTIONS: dict[int, Decimal] = {
    10: Decimal(450),
    20: Decimal(400),
}

# First-ever Distributor purchase: a flat one-time bundle, not a per-unit
# price -- exactly 40 keys for exactly this total. Paying it promotes the
# buyer's account to distributor (accounts.models.User.is_distributor),
# which is what unlocks DISTRIBUTOR_REPEAT_UNIT_PRICE on every purchase
# after this one, any quantity.
DISTRIBUTOR_ENTRY_QUANTITY = 40
DISTRIBUTOR_ENTRY_TOTAL = Decimal(15000)
DISTRIBUTOR_REPEAT_UNIT_PRICE = Decimal(350)
DISTRIBUTOR_REPEAT_MAX_QUANTITY = 200


@dataclass(frozen=True)
class PriceQuote:
    tier: str
    quantity: int
    unit_price: Decimal
    total: Decimal
    # True when paying this exact quote is what promotes the buyer to
    # distributor status (the first-ever Distributor purchase only).
    grants_distributor_status: bool


def quote_price(*, tier: str, quantity: int, buyer_is_distributor: bool) -> PriceQuote:
    """The one place a checkout's price is actually decided. Raises
    ValidationError for any combination that isn't one of the three tiers'
    actual real offers (e.g. a Bundled quantity that isn't 10 or 20)."""
    try:
        qty = int(quantity)
    except (TypeError, ValueError):
        raise ValidationError("quantity must be a whole number.") from None

    if tier == TIER_REGULAR:
        if not (1 <= qty <= REGULAR_MAX_QUANTITY):
            raise ValidationError(f"Regular quantity must be between 1 and {REGULAR_MAX_QUANTITY}.")
        # A distributor's "regular price" IS the discounted distributor
        # rate -- every future purchase, not just ones made through the
        # Distributor tier's own repeat-purchase path (same rate, same
        # account, so there's no reason to make them pick a different
        # card to get it).
        unit_price = DISTRIBUTOR_REPEAT_UNIT_PRICE if buyer_is_distributor else REGULAR_UNIT_PRICE
        return PriceQuote(
            tier=tier,
            quantity=qty,
            unit_price=unit_price,
            total=(unit_price * qty).quantize(Decimal("0.01")),
            grants_distributor_status=False,
        )

    if tier == TIER_BUNDLED:
        if qty not in BUNDLED_OPTIONS:
            options = " or ".join(str(q) for q in sorted(BUNDLED_OPTIONS))
            raise ValidationError(f"Bundled license quantity must be {options}.")
        unit_price = BUNDLED_OPTIONS[qty]
        return PriceQuote(
            tier=tier,
            quantity=qty,
            unit_price=unit_price,
            total=(unit_price * qty).quantize(Decimal("0.01")),
            grants_distributor_status=False,
        )

    if tier == TIER_DISTRIBUTOR:
        if buyer_is_distributor:
            if not (1 <= qty <= DISTRIBUTOR_REPEAT_MAX_QUANTITY):
                raise ValidationError(f"Quantity must be between 1 and {DISTRIBUTOR_REPEAT_MAX_QUANTITY}.")
            return PriceQuote(
                tier=tier,
                quantity=qty,
                unit_price=DISTRIBUTOR_REPEAT_UNIT_PRICE,
                total=(DISTRIBUTOR_REPEAT_UNIT_PRICE * qty).quantize(Decimal("0.01")),
                grants_distributor_status=False,
            )
        if qty != DISTRIBUTOR_ENTRY_QUANTITY:
            raise ValidationError(
                f"The Distributor entry package is exactly {DISTRIBUTOR_ENTRY_QUANTITY} license keys."
            )
        return PriceQuote(
            tier=tier,
            quantity=qty,
            unit_price=(DISTRIBUTOR_ENTRY_TOTAL / DISTRIBUTOR_ENTRY_QUANTITY).quantize(Decimal("0.01")),
            total=DISTRIBUTOR_ENTRY_TOTAL,
            grants_distributor_status=True,
        )

    raise ValidationError(f"Unknown tier: {tier!r}")
