from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsAdmin
from alerts.services import (
    InvalidRecipientEmail,
    RecipientAlreadyExists,
    add_alert_recipient,
    list_alert_recipients,
    remove_alert_recipient,
)


def serialize_recipient(recipient) -> dict:
    return {"id": recipient.id, "email": recipient.email}


class AlertRecipientListCreateView(APIView):
    """Admin: Settings -> Alerts. Every configured recipient gets an email
    for every logged activity (activity_log.models.ActivityEntry) -- see
    alerts.services.send_alert_for_activity."""

    permission_classes = (IsAdmin,)

    def get(self, request):
        return Response([serialize_recipient(r) for r in list_alert_recipients()])

    def post(self, request):
        email = (request.data.get("email") or "").strip()
        try:
            recipient = add_alert_recipient(email)
        except InvalidRecipientEmail:
            return Response({"detail": "Enter a valid email address."}, status=status.HTTP_400_BAD_REQUEST)
        except RecipientAlreadyExists:
            return Response(
                {"detail": "That email is already an alert recipient."}, status=status.HTTP_409_CONFLICT
            )
        return Response(serialize_recipient(recipient), status=status.HTTP_201_CREATED)


class AlertRecipientDetailView(APIView):
    permission_classes = (IsAdmin,)

    def delete(self, request, pk):
        if not remove_alert_recipient(pk):
            return Response(status=status.HTTP_404_NOT_FOUND)
        return Response(status=status.HTTP_204_NO_CONTENT)
