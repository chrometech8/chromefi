from accounts.models import User
from activity_log.models import ActivityEntry, ActivityVerb


def log_activity(
    *, actor: User | None, verb: ActivityVerb, target_label: str, detail: str = ""
) -> ActivityEntry:
    """Records one entry in the activity feed, called from the view that
    just completed the real action (after it succeeds, never speculatively
    before it). Also the one place that triggers email alerting -- every
    verb logged here is automatically a candidate alert, see
    alerts.services.send_alert_for_activity, so a feature never needs its
    own separate "also send an email" call site."""
    from alerts.services import send_alert_for_activity  # local import avoids a cycle on app load

    entry = ActivityEntry.objects.create(
        actor=actor, verb=verb, target_label=target_label, detail=detail
    )
    send_alert_for_activity(entry)
    return entry
