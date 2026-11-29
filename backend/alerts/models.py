from django.db import models


class AlertRecipient(models.Model):
    """One admin-configured email that gets notified for every logged
    activity (activity_log.models.ActivityEntry) -- a flat list, every
    recipient gets every alert. No per-recipient mute/per-type opt-out
    (Nexus's own alerts app has that, via a separate AlertRecipientMute
    table); left out here as a deliberate scope cut since this app has far
    fewer alertable verbs than Nexus's 30+, so "everyone gets everything"
    is still manageable without it. Add AlertRecipientMute the same way
    Nexus's own alerts app does if that stops being true."""

    email = models.EmailField(unique=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("email",)

    def __str__(self) -> str:
        return self.email
