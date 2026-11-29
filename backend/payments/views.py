from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from payments.models import LicensePurchase
from payments.serializers import CheckoutCreateSerializer, serialize_purchase
from payments.services import apply_xendit_webhook, create_checkout, reconcile_if_expired


class CheckoutCreateView(APIView):
    """Member: Purchase License page -- creates a LicensePurchase + a
    Xendit hosted invoice for the selected tier/quantity, and returns the
    checkout_url to redirect the buyer's browser to."""

    permission_classes = (IsAuthenticated,)

    def post(self, request):
        body = CheckoutCreateSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        purchase = create_checkout(
            buyer=request.user,
            tier=body.validated_data["tier"],
            quantity=body.validated_data["quantity"],
            success_return_url=body.validated_data["success_return_url"],
            failure_return_url=body.validated_data["failure_return_url"],
        )
        return Response(serialize_purchase(purchase), status=status.HTTP_201_CREATED)


class CheckoutStatusView(APIView):
    """Polled by the Purchase License page after the buyer is redirected
    back from Xendit, to find out whether the webhook has already landed
    (it usually beats the browser redirect, but not always) and show the
    issued license keys once it has."""

    permission_classes = (IsAuthenticated,)

    def get(self, request, reference_id):
        try:
            purchase = LicensePurchase.objects.get(reference_id=reference_id)
        except LicensePurchase.DoesNotExist:
            return Response(status=status.HTTP_404_NOT_FOUND)
        if purchase.buyer_id != request.user.id:
            return Response(status=status.HTTP_404_NOT_FOUND)
        return Response(serialize_purchase(reconcile_if_expired(purchase)))


class MyPurchasesView(APIView):
    """Backs a simple purchase-history list on the Purchase License page --
    every checkout this account has ever started, newest first."""

    permission_classes = (IsAuthenticated,)

    def get(self, request):
        purchases = LicensePurchase.objects.filter(buyer=request.user)
        return Response([serialize_purchase(reconcile_if_expired(p)) for p in purchases])


class XenditWebhookView(APIView):
    """Public (no session -- Xendit itself calls this, see
    payments.services.apply_xendit_webhook for the callback-token check
    that actually authenticates the request)."""

    permission_classes = (AllowAny,)

    def post(self, request):
        callback_token = request.headers.get("X-Callback-Token", "")
        body = request.data if isinstance(request.data, dict) else {}
        try:
            purchase = apply_xendit_webhook(body, callback_token)
        except ValidationError as exc:
            # Every rejection reason (bad token, unknown reference_id, ...)
            # is already recorded to PaymentWebhookEvent by
            # apply_xendit_webhook itself -- a 400 here is just Xendit's
            # own signal to not keep retrying a request that will never
            # succeed. str(exc) on a DRF ValidationError renders its raw
            # ErrorDetail list repr (e.g. "[ErrorDetail(string='...',
            # code='invalid')]") -- exc.detail unwrapped gives the plain
            # message Xendit's dashboard actually shows a human.
            detail = exc.detail
            message = str(detail[0]) if isinstance(detail, list) and detail else str(detail)
            return Response({"ok": False, "error": message}, status=status.HTTP_400_BAD_REQUEST)
        return Response({"ok": True, "referenceId": purchase.reference_id, "status": purchase.status})
