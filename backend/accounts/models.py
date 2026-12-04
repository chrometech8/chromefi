from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.contrib.auth.models import PermissionsMixin
from django.db import models


class Role(models.TextChoices):
    ADMIN = "admin", "Admin"
    MEMBER = "member", "Member"
    # A member account that may also use the ChromeFi Flasher's return-to-
    # stock tool and see COMFAST's stock image (downloads.models.
    # RESTRICTED_DEVICE_MODELS). Otherwise exactly a member: no admin area.
    TECHNICIAN = "technician", "Technician"


# Roles allowed to see and use the stock firmware (return to stock).
STOCK_FIRMWARE_ROLES = frozenset({Role.ADMIN, Role.TECHNICIAN})


class UserManager(BaseUserManager):
    def create_user(self, email, password=None, role=Role.MEMBER, **extra_fields):
        user = self.model(
            email=self.normalize_email(email).lower(), role=role, **extra_fields
        )
        if password:
            user.set_password(password)
        else:
            # Used for accounts provisioned by an admin invite (see
            # accounts.services.grant_role) -- the invited person sets their
            # own password via the password-reset email sent at creation
            # time, same flow as "forgot password".
            user.set_unusable_password()
        user.save(using=self._db)
        return user

    def create_superuser(self, email, password=None, **extra_fields):
        return self.create_user(
            email, password, role=Role.ADMIN, is_staff=True, is_superuser=True, **extra_fields
        )


class User(AbstractBaseUser, PermissionsMixin):
    email = models.EmailField(unique=True)
    name = models.CharField(max_length=255, blank=True)
    role = models.CharField(max_length=32, choices=Role, default=Role.MEMBER)
    is_staff = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    # Set once, automatically, the moment this account's first Distributor
    # tier purchase is paid (see payments.services.mark_purchase_paid) --
    # never unset. From then on every Distributor-tier purchase this
    # account makes gets the discounted repeat unit price instead of the
    # one-time bundle price, regardless of quantity.
    is_distributor = models.BooleanField(default=False)

    objects = UserManager()

    USERNAME_FIELD = "email"
    EMAIL_FIELD = "email"

    class Meta:
        constraints = (
            models.CheckConstraint(
                condition=models.Q(role__in=Role.values), name="user_role_valid"
            ),
        )

    def __str__(self):
        return self.email


class SentEmail(models.Model):
    """Audit log of every outbound email this app has attempted to send --
    one row per send attempt, success or failure. Mirrors the pattern this
    was ported from (ChromeTAB's api.mailer.SentEmail): accounts.mailer
    writes one row here on every call, so a failed SMTP send is visible in
    Django admin instead of only a server log line nobody's watching."""

    CATEGORY_CHOICES = (
        ("signup_welcome", "Signup welcome"),
        ("admin_signup_alert", "Admin signup alert"),
        ("password_reset", "Password reset"),
        ("set_password_invite", "Set password (invite)"),
        ("system_activity", "System activity alert"),
        ("license_purchase", "License purchase confirmation"),
    )
    STATUS_CHOICES = (("sent", "Sent"), ("failed", "Failed"))

    category = models.CharField(max_length=48, choices=CATEGORY_CHOICES)
    subject = models.CharField(max_length=240)
    recipient_email = models.EmailField()
    from_email = models.EmailField()
    preview = models.CharField(max_length=200, blank=True)
    status = models.CharField(max_length=16, choices=STATUS_CHOICES, default="sent")
    error_message = models.CharField(max_length=480, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        verbose_name_plural = "sent emails"

    def __str__(self) -> str:
        return f"{self.category} -> {self.recipient_email} ({self.status})"
