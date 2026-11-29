from __future__ import annotations

import hashlib
import hmac
import json
import logging
import secrets

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.exceptions import ValidationError

from accounts.mailer import send_license_purchase_email
from accounts.models import User
from activity_log.models import ActivityVerb
from activity_log.services import log_activity
from licenses.models import License, LicenseStatus
from payments import xendit
from payments.models import LicensePurchase, PaymentWebhookEvent, PurchaseStatus
from payments.pricing import quote_price

logger = logging.getLogger(__name__)

PAID_STATUSES = {"PAID", "SETTLED"}
FAILED_STATUSES = {"EXPIRED", "FAILED", "VOIDED"}

TIER_LABELS = dict(LicensePurchase.TIER_CHOICES)


def _new_reference_id() -> str:
    return f"CFLIC-{secrets.token_hex(6).upper()}"


def create_checkout(
    *,
    buyer: User,
    tier: str,
    quantity: int,
    success_return_url: str,
    failure_return_url: str,
) -> LicensePurchase:
    if not xendit.xendit_enabled():
        raise ValidationError("License purchases aren't configured yet. Please contact support.")
    if not success_return_url or not failure_return_url:
        raise ValidationError("Both success and failure return URLs are required.")

    quote = quote_price(tier=tier, quantity=quantity, buyer_is_distributor=buyer.is_distributor)

    purchase = LicensePurchase.objects.create(
        reference_id=_new_reference_id(),
        buyer=buyer,
        tier=quote.tier,
        quantity=quote.quantity,
        unit_price_php=quote.unit_price,
        total_php=quote.total,
        status=PurchaseStatus.PENDING,
    )

    description = f"ChromeFi {TIER_LABELS.get(quote.tier, quote.tier)} License x{quote.quantity}"
    invoice = xendit.create_invoice(
        reference_id=purchase.reference_id,
        amount=purchase.total_php,
        description=description,
        purchaser_email=buyer.email,
        purchaser_name=buyer.name,
        success_return_url=success_return_url,
        failure_return_url=failure_return_url,
        metadata={"purchase_reference_id": purchase.reference_id},
    )

    expiry_raw = invoice.get("expiry_date") or invoice.get("expires_at")
    expires_at = parse_datetime(str(expiry_raw)) if expiry_raw else None
    if expires_at and timezone.is_naive(expires_at):
        expires_at = timezone.make_aware(expires_at, timezone.get_current_timezone())

    purchase.provider_payment_id = str(invoice.get("id") or "").strip()
    purchase.checkout_url = str(invoice.get("invoice_url") or "").strip()
    purchase.expires_at = expires_at
    purchase.provider_payload = invoice if isinstance(invoice, dict) else {}
    purchase.save(
        update_fields=["provider_payment_id", "checkout_url", "expires_at", "provider_payload", "updated_at"]
    )
    return purchase


def _issue_licenses_for_purchase(purchase: LicensePurchase) -> list[str]:
    if purchase.issued_license_keys_json:
        return purchase.issued_license_keys_json

    with transaction.atomic():
        locked = LicensePurchase.objects.select_for_update().get(pk=purchase.pk)
        if locked.issued_license_keys_json:
            return locked.issued_license_keys_json

        plan_label = TIER_LABELS.get(locked.tier, locked.tier)
        created = License.objects.bulk_create(
            [
                License(owner=locked.buyer, plan=plan_label, status=LicenseStatus.ACTIVE)
                for _ in range(locked.quantity)
            ]
        )
        keys = [lic.license_key for lic in created]
        locked.issued_license_keys_json = keys
        locked.save(update_fields=["issued_license_keys_json", "updated_at"])
        return keys


def mark_purchase_paid(purchase: LicensePurchase, *, provider_payload: dict | None = None) -> LicensePurchase:
    with transaction.atomic():
        locked = LicensePurchase.objects.select_for_update().get(pk=purchase.pk)
        if locked.status == PurchaseStatus.PAID:
            return locked
        locked.status = PurchaseStatus.PAID
        locked.paid_at = timezone.now()
        if provider_payload is not None:
            locked.provider_payload = provider_payload
        locked.save(update_fields=["status", "paid_at", "provider_payload", "updated_at"])

    keys = _issue_licenses_for_purchase(locked)
    tier_label = TIER_LABELS.get(locked.tier, locked.tier)

    quote = quote_price(
        tier=locked.tier, quantity=locked.quantity, buyer_is_distributor=locked.buyer.is_distributor
    )
    if quote.grants_distributor_status and not locked.buyer.is_distributor:
        locked.buyer.is_distributor = True
        locked.buyer.save(update_fields=["is_distributor"])

    log_activity(
        actor=locked.buyer,
        verb=ActivityVerb.LICENSE_PURCHASED,
        target_label=f"{tier_label} x{locked.quantity} ({locked.buyer.email})",
        detail="\n".join(keys),
    )
    send_license_purchase_email(
        recipient_email=locked.buyer.email,
        full_name=locked.buyer.name,
        tier_label=tier_label,
        quantity=locked.quantity,
        total_php=locked.total_php,
        license_keys=keys,
    )
    return LicensePurchase.objects.get(pk=locked.pk)


def mark_purchase_failed(
    purchase: LicensePurchase, *, status_value: str, provider_payload: dict | None = None
) -> LicensePurchase:
    with transaction.atomic():
        locked = LicensePurchase.objects.select_for_update().get(pk=purchase.pk)
        if locked.status == PurchaseStatus.PAID:
            return locked
        locked.status = status_value
        if provider_payload is not None:
            locked.provider_payload = provider_payload
        locked.save(update_fields=["status", "provider_payload", "updated_at"])
        return locked


def reconcile_if_expired(purchase: LicensePurchase) -> LicensePurchase:
    """A pending purchase is only ever meant to sit at "pending" until
    Xendit's own webhook reports paid/expired/failed -- but a webhook
    delivery can be delayed, dropped, or (if the callback token/URL is
    ever misconfigured) never arrive at all, and nothing should leave a
    purchase permanently stuck showing "pending" to its buyer because of
    that. Called on every read of a purchase's status (checkout polling,
    purchase history) as a self-healing backstop: once the invoice's own
    expiry has passed with no paid webhook having landed, there's no
    legitimate way for it to still succeed, so it's safe to resolve it to
    expired right here instead of waiting indefinitely on Xendit."""
    is_pending = purchase.status == PurchaseStatus.PENDING
    is_past_expiry = purchase.expires_at and timezone.now() > purchase.expires_at
    if is_pending and is_past_expiry:
        return mark_purchase_failed(purchase, status_value=PurchaseStatus.EXPIRED)
    return purchase


def _compute_body_hash(payload: dict) -> str:
    try:
        canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
    except Exception:  # noqa: BLE001 -- best-effort hash input only, never worth rejecting a webhook over
        canonical = str(payload)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _record_webhook_event(
    *,
    body: dict,
    body_sha256: str,
    event_id: str,
    event_type: str,
    reference_id: str,
    provider_payment_id: str,
    signature_valid: bool,
    outcome: str,
    detail: str = "",
) -> PaymentWebhookEvent:
    cleaned_event_id = (event_id or "").strip()[:120]
    if cleaned_event_id:
        obj, _ = PaymentWebhookEvent.objects.get_or_create(
            source=PaymentWebhookEvent.SOURCE_XENDIT,
            event_id=cleaned_event_id,
            defaults={
                "event_type": (event_type or "")[:64],
                "reference_id": (reference_id or "")[:64],
                "provider_payment_id": (provider_payment_id or "")[:120],
                "body_sha256": body_sha256[:64],
                "signature_valid": signature_valid,
                "outcome": (outcome or "received")[:24],
                "detail": (detail or "")[:240],
            },
        )
        if obj.outcome != outcome or obj.detail != detail:
            obj.outcome = (outcome or "received")[:24]
            obj.detail = (detail or "")[:240]
            obj.signature_valid = signature_valid
            obj.save(update_fields=["outcome", "detail", "signature_valid"])
        return obj
    return PaymentWebhookEvent.objects.create(
        source=PaymentWebhookEvent.SOURCE_XENDIT,
        event_id="",
        event_type=(event_type or "")[:64],
        reference_id=(reference_id or "")[:64],
        provider_payment_id=(provider_payment_id or "")[:120],
        body_sha256=body_sha256[:64],
        signature_valid=signature_valid,
        outcome=(outcome or "received")[:24],
        detail=(detail or "")[:240],
    )


def apply_xendit_webhook(payload: dict, callback_token: str) -> LicensePurchase:
    """Processes one Xendit webhook delivery for the Invoice API
    (invoice.paid / invoice.expired / invoice.failed). Same PCI-SAQ-A
    controls as ChromeTAB's own apply_xendit_license_payment_callback:
    constant-time token compare, append-only audit log, idempotent on
    Xendit's own event id."""
    body = payload if isinstance(payload, dict) else {}
    data = body.get("data") if isinstance(body.get("data"), dict) else body

    body_sha256 = _compute_body_hash(body)
    event_id = str(body.get("id") or data.get("id") or "").strip()
    event_type = str(body.get("event") or body.get("status") or "").strip().lower()
    reference_id = str(
        data.get("external_id")
        or body.get("external_id")
        or (data.get("metadata") or {}).get("purchase_reference_id")
        or (body.get("metadata") or {}).get("purchase_reference_id")
        or ""
    ).strip()
    provider_payment_id = str(data.get("id") or body.get("id") or "").strip()

    expected = (getattr(settings, "XENDIT_CALLBACK_TOKEN", "") or "").strip()
    if not expected:
        _record_webhook_event(
            body=body, body_sha256=body_sha256, event_id=event_id, event_type=event_type,
            reference_id=reference_id, provider_payment_id=provider_payment_id,
            signature_valid=False, outcome="rejected", detail="callback_token_not_configured",
        )
        raise ValidationError("Xendit callback token is not configured.")

    signature_valid = hmac.compare_digest((callback_token or "").strip(), expected)
    if not signature_valid:
        _record_webhook_event(
            body=body, body_sha256=body_sha256, event_id=event_id, event_type=event_type,
            reference_id=reference_id, provider_payment_id=provider_payment_id,
            signature_valid=False, outcome="rejected", detail="invalid_callback_token",
        )
        logger.warning(
            "Rejected Xendit webhook with bad token (event_id=%s ref=%s)",
            event_id or "<none>",
            reference_id or "<none>",
        )
        raise ValidationError("Invalid Xendit callback token.")

    if event_id:
        prior = PaymentWebhookEvent.objects.filter(
            source=PaymentWebhookEvent.SOURCE_XENDIT, event_id=event_id, outcome__in=("paid", "failed"),
        ).first()
        if prior is not None and reference_id:
            already = LicensePurchase.objects.filter(reference_id=reference_id).first()
            if already is not None:
                _record_webhook_event(
                    body=body, body_sha256=body_sha256, event_id=event_id, event_type=event_type,
                    reference_id=reference_id, provider_payment_id=provider_payment_id,
                    signature_valid=True, outcome="duplicate", detail=f"prior_outcome={prior.outcome}",
                )
                return already

    if not reference_id:
        _record_webhook_event(
            body=body, body_sha256=body_sha256, event_id=event_id, event_type=event_type,
            reference_id="", provider_payment_id=provider_payment_id,
            signature_valid=True, outcome="rejected", detail="missing_reference_id",
        )
        raise ValidationError("Missing reference_id in callback payload.")

    purchase = LicensePurchase.objects.filter(reference_id=reference_id).first()
    if not purchase:
        _record_webhook_event(
            body=body, body_sha256=body_sha256, event_id=event_id, event_type=event_type,
            reference_id=reference_id, provider_payment_id=provider_payment_id,
            signature_valid=True, outcome="rejected", detail="purchase_not_found",
        )
        raise ValidationError("License purchase not found for callback.")

    if provider_payment_id:
        purchase.provider_payment_id = provider_payment_id
    purchase.provider_payload = body
    purchase.save(update_fields=["provider_payment_id", "provider_payload", "updated_at"])

    status_value = str(data.get("status") or body.get("status") or "").strip().upper()

    if event_type == "invoice.paid" or status_value in PAID_STATUSES:
        result = mark_purchase_paid(purchase, provider_payload=body)
        _record_webhook_event(
            body=body, body_sha256=body_sha256, event_id=event_id, event_type=event_type,
            reference_id=reference_id, provider_payment_id=provider_payment_id,
            signature_valid=True, outcome="paid", detail=f"status={status_value}",
        )
        return result

    if event_type in {"invoice.expired", "invoice.failed"} or status_value in FAILED_STATUSES:
        normalized = status_value.lower() or "failed"
        result = mark_purchase_failed(purchase, status_value=normalized, provider_payload=body)
        _record_webhook_event(
            body=body, body_sha256=body_sha256, event_id=event_id, event_type=event_type,
            reference_id=reference_id, provider_payment_id=provider_payment_id,
            signature_valid=True, outcome="failed", detail=f"status={status_value}",
        )
        return result

    _record_webhook_event(
        body=body, body_sha256=body_sha256, event_id=event_id, event_type=event_type,
        reference_id=reference_id, provider_payment_id=provider_payment_id,
        signature_valid=True, outcome="ack", detail=f"status={status_value}",
    )
    return purchase
