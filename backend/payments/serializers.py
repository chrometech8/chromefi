from rest_framework import serializers

from payments.models import LicensePurchase
from payments.pricing import TIERS


class CheckoutCreateSerializer(serializers.Serializer):
    tier = serializers.ChoiceField(choices=TIERS)
    quantity = serializers.IntegerField(min_value=1)
    success_return_url = serializers.CharField()
    failure_return_url = serializers.CharField()


def serialize_purchase(purchase: LicensePurchase) -> dict:
    return {
        "referenceId": purchase.reference_id,
        "tier": purchase.tier,
        "quantity": purchase.quantity,
        "unitPricePhp": str(purchase.unit_price_php),
        "totalPhp": str(purchase.total_php),
        "status": purchase.status,
        "checkoutUrl": purchase.checkout_url,
        "expiresAt": purchase.expires_at.isoformat() if purchase.expires_at else None,
        "paidAt": purchase.paid_at.isoformat() if purchase.paid_at else None,
        "issuedLicenseKeys": purchase.issued_license_keys_json,
        "createdAt": purchase.created_at.isoformat(),
    }
