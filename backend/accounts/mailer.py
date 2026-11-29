"""Outbound email -- ported from ChromeTAB's api.mailer (the mailer already
in production use at info@chrome-technology.com), trimmed to the handful of
message types this app actually sends. Same shared branded template, same
SMTP-send + audit-log wrapper, same per-message-type helper-function shape,
so this doesn't drift into its own second convention."""

import logging
import re
import threading

from django.conf import settings
from django.core.mail import EmailMultiAlternatives
from django.db import connection
from django.template.loader import render_to_string

logger = logging.getLogger(__name__)


def _brand_context() -> dict:
    return {
        "brand_name": "Chrome Technology",
        "support_email": "info@chrome-technology.com",
        # The app's own favicon -- already deployed, publicly reachable
        # (no auth, unlike S3 attachment URLs), and stable across builds
        # (served verbatim from frontend/public/, not Vite's
        # content-hashed src/assets/ bundle output).
        "logo_url": "https://manager.chrome-technology.com/favicon-512.png",
    }


# Level -> accent palette for the shared event email template. Glyphs are
# plain Unicode text (not SVG/emoji) since Outlook's Word rendering engine
# is the least capable client this needs to render correctly in.
_LEVEL_STYLES = {
    "info": {
        "accent": "#2a6af5",
        "pill_text": "#b9d0ff",
        "notice_bg": "#eef3ff",
        "notice_border": "#dce6ff",
        "notice_label": "#0e40cc",
        "icon_glyph": "i",
    },
    "success": {
        "accent": "#22c08e",
        "pill_text": "#bdf3dd",
        "notice_bg": "#e6f7ef",
        "notice_border": "#97d9b6",
        "notice_label": "#0a7840",
        "icon_glyph": "&#10003;",
    },
    "warning": {
        "accent": "#f5b849",
        "pill_text": "#ffe9b8",
        "notice_bg": "#fef8e9",
        "notice_border": "#f0d090",
        "notice_label": "#8a4e00",
        "icon_glyph": "!",
    },
}


def _resolve_level_style(level: str) -> dict:
    return _LEVEL_STYLES.get((level or "info").strip().lower(), _LEVEL_STYLES["info"])


_HTML_TAG_RE = re.compile(r"<[^>]+>")


def _build_preview(text_body: str, html_body: str) -> str:
    source = (text_body or "").strip()
    if not source and html_body:
        source = _HTML_TAG_RE.sub(" ", html_body)
    return " ".join(source.split())[:200]


def _record_sent_email(
    *, category: str, subject: str, recipient: str, from_email: str,
    text_body: str, html_body: str, status: str, error_message: str = "",
) -> None:
    try:
        from accounts.models import SentEmail  # local import avoids a cycle on app load

        SentEmail.objects.create(
            category=category,
            subject=subject[:240],
            recipient_email=recipient[:254],
            from_email=from_email[:254],
            preview=_build_preview(text_body, html_body),
            status=status if status in {"sent", "failed"} else "sent",
            error_message=error_message[:480],
        )
    except Exception:  # pragma: no cover -- logging only, never break the send path
        logger.exception(
            "Failed to record SentEmail audit row (category=%s recipient=%s)", category, recipient
        )


def _send_and_record(
    *, category: str, subject: str, recipient: str, from_email: str, text_body: str, html_body: str
) -> None:
    message = EmailMultiAlternatives(subject=subject, body=text_body, from_email=from_email, to=[recipient])
    message.attach_alternative(html_body, "text/html")

    try:
        message.send(fail_silently=settings.EMAIL_FAIL_SILENTLY)
    except Exception as exc:
        logger.exception("Failed to send %s email to=%s host=%s", category, recipient, settings.EMAIL_HOST)
        _record_sent_email(
            category=category, subject=subject, recipient=recipient, from_email=from_email,
            text_body=text_body, html_body=html_body, status="failed",
            error_message=f"{type(exc).__name__}: {exc}",
        )
        return

    _record_sent_email(
        category=category, subject=subject, recipient=recipient, from_email=from_email,
        text_body=text_body, html_body=html_body, status="sent",
    )


def _dispatch_email(*, category: str, subject: str, recipient: str, text_body: str, html_body: str) -> bool:
    """Hands the actual SMTP send off to a background thread instead of
    blocking the request that triggered it (generating a license, signing
    up, requesting a password reset, ...) on however long the mail server
    takes to respond -- including however long it takes to time out if
    it's unreachable (an unreachable/firewalled SMTP host is exactly what
    made License Keys' own "Generate" hang -- see SentEmail for the
    per-attempt outcome instead of this call's own return value, which no
    caller actually branches on today). The background thread gets its own
    DB connection (Django connections are thread-local) and must close it
    itself since it never goes through request_finished like the request's
    own thread does -- a daemon thread so a recycling worker process can't
    hang around waiting on one that's still mid-send."""
    from_email = settings.DEFAULT_FROM_EMAIL

    def _run():
        try:
            _send_and_record(
                category=category, subject=subject, recipient=recipient, from_email=from_email,
                text_body=text_body, html_body=html_body,
            )
        finally:
            connection.close()

    threading.Thread(target=_run, daemon=True).start()
    return True


def _send_event_email(
    *, recipient_email: str, subject: str, preheader: str, event_label: str, title: str,
    subtitle: str, greeting_name: str = "", summary_lines: list[str] | None = None,
    detail_rows: list[dict] | None = None, notice_label: str = "", notice_text: str = "",
    action_label: str = "", action_url: str = "", footer_text: str = "",
    category: str = "event", level: str = "info",
) -> bool:
    recipient = (recipient_email or "").strip().lower()
    if not recipient:
        return False

    style = _resolve_level_style(level)
    context = _brand_context()
    context.update(
        {
            "preheader": preheader,
            "event_label": event_label,
            "title": title,
            "subtitle": subtitle,
            "greeting_name": greeting_name or "there",
            "recipient_email": recipient,
            "summary_lines": summary_lines or [],
            "detail_rows": detail_rows or [],
            "notice_label": notice_label,
            "notice_text": notice_text,
            "action_label": action_label,
            "action_url": action_url,
            "footer_text": footer_text,
            "level_accent": style["accent"],
            "level_pill_text": style["pill_text"],
            "level_notice_bg": style["notice_bg"],
            "level_notice_border": style["notice_border"],
            "level_notice_label": style["notice_label"],
            "level_icon_glyph": style["icon_glyph"],
        }
    )

    text_body = render_to_string("accounts/email/premium_event.txt", context)
    html_body = render_to_string("accounts/email/premium_event.html", context)
    return _dispatch_email(
        category=category, subject=subject, recipient=recipient, text_body=text_body, html_body=html_body
    )


def send_signup_welcome_email(*, recipient_email: str, full_name: str) -> bool:
    return _send_event_email(
        category="signup_welcome",
        level="success",
        recipient_email=recipient_email,
        subject="Welcome to ChromeFi Manager",
        preheader="Your ChromeFi Manager account is ready.",
        event_label="Account Created",
        title=f"Welcome aboard, {full_name or 'there'}",
        subtitle="Your account is active and ready to use.",
        greeting_name=full_name,
        summary_lines=["You can now sign in with your email and password."],
        detail_rows=[{"label": "Account Email", "value": recipient_email}],
        notice_label="Getting Started",
        notice_text="Use your registered email to sign in from the login page.",
        footer_text="This is an automated onboarding email from Chrome Technology.",
    )


def send_admin_new_signup_alert_email(
    *, recipient_email: str, admin_name: str, new_user_full_name: str, new_user_email: str,
) -> bool:
    return _send_event_email(
        category="admin_signup_alert",
        level="info",
        recipient_email=recipient_email,
        subject="New User Registered in ChromeFi Manager",
        preheader="A new account was just created.",
        event_label="Account Signup Alert",
        title="New user registration detected",
        subtitle="A new account has been created through public signup.",
        greeting_name=admin_name,
        summary_lines=["Review the new account in Members if role or access needs changing."],
        detail_rows=[
            {"label": "New User", "value": new_user_full_name or "Unknown"},
            {"label": "Email", "value": new_user_email},
        ],
        notice_label="Action",
        notice_text="Open Members to verify this account's role.",
    )


def send_password_reset_email(
    *, recipient_email: str, full_name: str, reset_url: str, expires_minutes: int = 30,
) -> bool:
    return _send_event_email(
        category="password_reset",
        level="warning",
        recipient_email=recipient_email,
        subject="Password Reset Request",
        preheader="Use this secure link to reset your ChromeFi Manager password.",
        event_label="Password Reset",
        title="Reset your password",
        subtitle="A password reset was requested for your account.",
        greeting_name=full_name,
        summary_lines=[
            "Use the button below to set a new password.",
            "If you did not request this, you can safely ignore this email.",
        ],
        detail_rows=[
            {"label": "Account Email", "value": recipient_email},
            {"label": "Link Expiry", "value": f"{expires_minutes} minutes"},
        ],
        notice_label="Security Notice",
        notice_text="For your protection, this link can only be used once and for a limited time.",
        action_label="Reset Password",
        action_url=reset_url,
    )


def send_system_activity_alert_email(
    *, recipient_email: str, verb_label: str, target_label: str, detail_lines: list[str],
    actor_label: str, created_at_label: str,
) -> bool:
    """One email per activity_log.models.ActivityEntry, to every configured
    alerts.models.AlertRecipient -- see alerts.services.send_alert_for_activity,
    the only caller. Generic by design (same reasoning as Nexus's own
    alerts/activity.txt/.html): with a handful of alertable verbs today and
    more likely later, a bespoke template per kind isn't maintainable, so
    every one of them renders through this same shared event-email shape
    the rest of this module already uses for signup/invite/reset mail."""
    return _send_event_email(
        category="system_activity",
        level="info",
        recipient_email=recipient_email,
        subject=f"[ChromeFi Manager] {verb_label}: {target_label}",
        preheader=f"{verb_label}: {target_label}",
        event_label="System Activity",
        title=verb_label,
        subtitle=target_label,
        summary_lines=detail_lines,
        detail_rows=[
            {"label": "Performed By", "value": actor_label},
            {"label": "When", "value": created_at_label},
        ],
        footer_text="You're receiving this because you're a configured alert recipient in Settings.",
    )


def send_set_password_invite_email(*, recipient_email: str, full_name: str, reset_url: str) -> bool:
    """Sent when an admin creates/invites an account directly (Members page
    or the `grant_role` command) rather than the person signing themselves
    up -- reuses the same reset-link mechanism as "forgot password" since
    there's no separate password to hand them yet."""
    return _send_event_email(
        category="set_password_invite",
        level="info",
        recipient_email=recipient_email,
        subject="Your ChromeFi Manager Account Is Ready",
        preheader="Set your password to access ChromeFi Manager.",
        event_label="Account Invite",
        title="Set your password",
        subtitle="An account was created for you in ChromeFi Manager.",
        greeting_name=full_name,
        summary_lines=["Use the secure button below to set your password and sign in."],
        detail_rows=[{"label": "Account Email", "value": recipient_email}],
        notice_label="Account Setup",
        notice_text="This invite link lets you set your password for the new account.",
        action_label="Set Password",
        action_url=reset_url,
    )


def send_license_purchase_email(
    *, recipient_email: str, full_name: str, tier_label: str, quantity: int,
    total_php, license_keys: list[str],
) -> bool:
    """Sent once payments.services.mark_purchase_paid confirms a Xendit
    payment and issues the actual License rows -- the one place a buyer
    learns their new keys without having to go find them in Licensing."""
    return _send_event_email(
        category="license_purchase",
        level="success",
        recipient_email=recipient_email,
        subject=f"Your {tier_label} License Purchase Is Confirmed",
        preheader=f"{quantity} license key(s) issued.",
        event_label="Purchase Confirmed",
        title="Payment received",
        subtitle=f"{tier_label} license x{quantity} -- ₱{total_php}",
        greeting_name=full_name,
        summary_lines=license_keys,
        detail_rows=[
            {"label": "Tier", "value": tier_label},
            {"label": "Quantity", "value": str(quantity)},
            {"label": "Total Paid", "value": f"₱{total_php}"},
        ],
        notice_label="Next Step",
        notice_text="Find these under Licensing > My Licenses any time, or activate one directly on "
        "your router's System page.",
        footer_text="Thanks for your purchase -- questions about your order? Just reply to this email.",
    )
