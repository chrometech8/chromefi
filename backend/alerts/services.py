from __future__ import annotations

import datetime
from zoneinfo import ZoneInfo

from django.core.exceptions import ValidationError
from django.core.validators import validate_email

from activity_log.models import ActivityEntry, ActivityVerb
from alerts.models import AlertRecipient

# Every alert email's timestamp renders in Philippine time, not this
# server's own clock (settings.TIME_ZONE is "UTC") -- same reasoning as
# Nexus's own alerts.services.format_alert_timestamp: this app's actual
# recipients read these from Manila. Local to alert emails only, not a
# global TIME_ZONE change -- nothing else (the API, Django admin) has
# asked for this treatment.
_ALERT_DISPLAY_TZ = ZoneInfo("Asia/Manila")


def format_alert_timestamp(value: datetime.datetime) -> str:
    return value.astimezone(_ALERT_DISPLAY_TZ).strftime("%b %d, %Y %I:%M %p") + " PHT"


class InvalidRecipientEmail(Exception):
    def __init__(self, email: str):
        self.email = email
        super().__init__(email)


class RecipientAlreadyExists(Exception):
    def __init__(self, email: str):
        self.email = email
        super().__init__(email)


def list_alert_recipients() -> list[AlertRecipient]:
    return list(AlertRecipient.objects.all())


def add_alert_recipient(email: str) -> AlertRecipient:
    email = email.strip().lower()
    try:
        validate_email(email)
    except ValidationError as exc:
        raise InvalidRecipientEmail(email) from exc
    if AlertRecipient.objects.filter(email__iexact=email).exists():
        raise RecipientAlreadyExists(email)
    return AlertRecipient.objects.create(email=email)


def remove_alert_recipient(recipient_id: int) -> bool:
    deleted, _ = AlertRecipient.objects.filter(id=recipient_id).delete()
    return deleted > 0


def send_alert_for_activity(entry: ActivityEntry) -> None:
    """The one place any logged activity actually turns into an email --
    called once from activity_log.services.log_activity right after it
    writes `entry`. Does nothing (not even a log line) if there are no
    configured recipients yet, same "a recipient-less alert is silently
    skipped" shape Nexus's own send_alert has."""
    recipients = list(AlertRecipient.objects.values_list("email", flat=True))
    if not recipients:
        return

    from accounts.mailer import send_system_activity_alert_email  # local import avoids a cycle on app load

    actor_label = entry.actor.email if entry.actor_id else "System"
    verb_label = ActivityVerb(entry.verb).label
    created_at_label = format_alert_timestamp(entry.created_at)
    # One summary bullet per line -- a single-line detail (the common case,
    # e.g. "Role set to admin") still renders as exactly one line; a
    # newline-joined list (e.g. every key from one License Keys "Generate"
    # call) renders as one bullet per key instead of a single squished line.
    detail_lines = [line for line in entry.detail.splitlines() if line.strip()]

    for recipient_email in recipients:
        send_system_activity_alert_email(
            recipient_email=recipient_email,
            verb_label=verb_label,
            target_label=entry.target_label,
            detail_lines=detail_lines,
            actor_label=actor_label,
            created_at_label=created_at_label,
        )
