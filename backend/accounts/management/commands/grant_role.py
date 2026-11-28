from django.core.management.base import BaseCommand

from accounts.models import Role
from accounts.services import grant_role


class Command(BaseCommand):
    help = "Create or update an account and set its role. The only way accounts exist."

    def add_arguments(self, parser):
        parser.add_argument("--email", required=True)
        parser.add_argument("--role", required=True, choices=Role.values)
        parser.add_argument("--name")

    def handle(self, *args, email, role, name, **options):
        user, created = grant_role(email=email, role=role, name=name)
        verb = "Created" if created else "Updated"
        self.stdout.write(f"{verb} {user.email}: role={user.role}")
