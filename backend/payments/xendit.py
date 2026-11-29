"""Xendit API client -- adapted from ChromeTAB's own working integration
(portal/backend/api/payments.py), trimmed to just the Invoice API
(/v2/invoices). ChromeTAB uses /v3/payment_requests for per-channel
control (a payment-method picker in its own UI); this app has no such
picker -- the buyer picks GCash/Maya/card/etc. on Xendit's own hosted
invoice page, which the Invoice API already returns a single checkout_url
for. Same auth scheme (HTTP Basic, secret key as the username, blank
password), same stdlib-only HTTP client (no xendit-python SDK dependency)."""

from __future__ import annotations

import base64
import json
from decimal import Decimal
from urllib import error
from urllib import request as urllib_request

from django.conf import settings
from rest_framework.exceptions import ValidationError


def xendit_secret_key() -> str:
    return (getattr(settings, "XENDIT_SECRET_KEY", "") or "").strip()


def xendit_enabled() -> bool:
    return bool(xendit_secret_key())


def _xendit_request(*, method: str, path: str, payload: dict | None = None) -> dict:
    secret = xendit_secret_key()
    if not secret:
        raise ValidationError("Xendit is not configured on this server yet.")

    api_base = (getattr(settings, "XENDIT_API_BASE_URL", "") or "https://api.xendit.co").rstrip("/")
    body_bytes = json.dumps(payload).encode("utf-8") if payload is not None else None
    auth_token = base64.b64encode(f"{secret}:".encode()).decode("ascii")

    req = urllib_request.Request(url=f"{api_base}{path}", method=method.upper(), data=body_bytes)
    req.add_header("Accept", "application/json")
    req.add_header("Authorization", f"Basic {auth_token}")
    if body_bytes is not None:
        req.add_header("Content-Type", "application/json")

    try:
        with urllib_request.urlopen(req, timeout=20) as resp:
            raw = resp.read().decode("utf-8")
            data = json.loads(raw) if raw else {}
            return data if isinstance(data, dict) else {}
    except error.HTTPError as exc:
        try:
            detail = exc.read().decode("utf-8")
        except Exception:  # noqa: BLE001 -- best-effort error detail only; re-raised as ValidationError either way
            detail = str(exc)
        raise ValidationError(f"Xendit request failed: {detail or exc.code}") from exc
    except Exception as exc:
        raise ValidationError(f"Xendit request failed: {exc}") from exc


def create_invoice(
    *,
    reference_id: str,
    amount: Decimal,
    description: str,
    purchaser_email: str,
    purchaser_name: str,
    success_return_url: str,
    failure_return_url: str,
    metadata: dict,
) -> dict:
    """POST /v2/invoices -- external_id is set to our own reference_id so
    the webhook (which carries external_id, not reference_id, for Invoice
    events) can be correlated straight back to the LicensePurchase row."""
    body = {
        "external_id": reference_id,
        "amount": float(Decimal(str(amount or 0)).quantize(Decimal("0.01"))),
        "currency": "PHP",
        "description": description,
        "payer_email": purchaser_email,
        "customer": {
            "given_names": (purchaser_name or "").split(" ", 1)[0] or "ChromeFi",
            "email": purchaser_email,
        },
        "success_redirect_url": success_return_url,
        "failure_redirect_url": failure_return_url,
        # Enough for the buyer to complete GCash/Maya/card without leaving
        # stale invoices in the Xendit dashboard.
        "invoice_duration": 60 * 30,
        "should_send_email": False,
        "metadata": metadata if isinstance(metadata, dict) else {},
    }
    return _xendit_request(method="POST", path="/v2/invoices", payload=body)
