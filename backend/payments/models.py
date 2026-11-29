from django.conf import settings
from django.db import models

from payments.pricing import TIER_BUNDLED, TIER_DISTRIBUTOR, TIER_REGULAR


class PurchaseStatus(models.TextChoices):
    PENDING = "pending", "Pending"
    PAID = "paid", "Paid"
    FAILED = "failed", "Failed"
    EXPIRED = "expired", "Expired"


class LicensePurchase(models.Model):
    """One checkout attempt for one or more license keys via Xendit --
    created the moment a member clicks Buy/checkout on the Purchase
    License page, not once payment is confirmed. `status` starts pending
    and only ever moves forward (pending -> paid, or pending -> failed/
    expired) via payments.services, driven by the Xendit webhook."""

    TIER_CHOICES = (
        (TIER_REGULAR, "Regular"),
        (TIER_BUNDLED, "Bundled"),
        (TIER_DISTRIBUTOR, "Distributor"),
    )

    reference_id = models.CharField(max_length=64, unique=True, db_index=True)
    buyer = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="license_purchases"
    )
    tier = models.CharField(max_length=16, choices=TIER_CHOICES)
    quantity = models.PositiveIntegerField()
    unit_price_php = models.DecimalField(max_digits=10, decimal_places=2)
    total_php = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=8, default="PHP")
    status = models.CharField(
        max_length=16, choices=PurchaseStatus, default=PurchaseStatus.PENDING, db_index=True
    )
    provider = models.CharField(max_length=24, default="xendit")
    provider_payment_id = models.CharField(max_length=120, blank=True, default="", db_index=True)
    checkout_url = models.TextField(blank=True, default="")
    expires_at = models.DateTimeField(null=True, blank=True)
    paid_at = models.DateTimeField(null=True, blank=True)
    provider_payload = models.JSONField(default=dict, blank=True)
    # Set once payment is confirmed (payments.services.mark_purchase_paid)
    # -- the actual License.license_key values this purchase issued, so
    # the buyer's own confirmation page/email can show them without a
    # second query across however many License rows this purchase created.
    issued_license_keys_json = models.JSONField(default=list, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self) -> str:
        return f"{self.reference_id} ({self.tier} x{self.quantity}, {self.status})"


class PaymentWebhookEvent(models.Model):
    """Append-only audit log of every Xendit webhook receipt -- mirrors
    ChromeTAB's own portal/backend/api/models.py PaymentWebhookEvent
    (same compliance reasoning: a tamper-evident log of what Xendit sent,
    without storing the payload itself twice, plus the idempotency check
    that stops a Xendit retry from reprocessing/reissuing)."""

    SOURCE_XENDIT = "xendit"

    source = models.CharField(max_length=24, default=SOURCE_XENDIT, db_index=True)
    event_id = models.CharField(max_length=120, blank=True, default="", db_index=True)
    event_type = models.CharField(max_length=64, blank=True, default="")
    reference_id = models.CharField(max_length=64, blank=True, default="", db_index=True)
    provider_payment_id = models.CharField(max_length=120, blank=True, default="")
    body_sha256 = models.CharField(max_length=64, blank=True, default="", db_index=True)
    signature_valid = models.BooleanField(default=False)
    outcome = models.CharField(max_length=24, default="received", db_index=True)
    detail = models.CharField(max_length=240, blank=True, default="")
    received_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-received_at",)
        constraints = (
            models.UniqueConstraint(
                fields=["source", "event_id"],
                condition=~models.Q(event_id=""),
                name="payment_webhook_event_unique_event_id",
            ),
        )

    def __str__(self) -> str:
        return f"{self.source}:{self.event_type} ref={self.reference_id} {self.outcome}"
