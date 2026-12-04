import datetime
import shutil
import tempfile
from unittest import mock

from django.core.files.base import ContentFile
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from accounts.models import Role, User
from activity_log.models import ActivityEntry, ActivityVerb
from alerts.models import AlertRecipient
from downloads.models import DeviceModel, FirmwareImage
from licenses.models import License, LicenseStatus

DEVICE = "8C:3D:16:0A:59:25"
STOCK_BYTES = b"stock-image-bytes"


class StockFirmwareTests(TestCase):
    """The return-to-stock guard: the stock image goes out only for a
    router whose license is activated on it and active, and never through
    the member/router download paths."""

    @classmethod
    def setUpClass(cls):
        cls._media = tempfile.mkdtemp()
        cls._media_override = override_settings(MEDIA_ROOT=cls._media)
        cls._media_override.enable()
        super().setUpClass()

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        cls._media_override.disable()
        shutil.rmtree(cls._media, ignore_errors=True)

    def setUp(self):
        self.admin = User.objects.create_user(email="a@example.com", password="x", role=Role.ADMIN)
        self.member = User.objects.create_user(email="m@example.com", password="x", role=Role.MEMBER)
        self.tech = User.objects.create_user(email="t@example.com", password="x", role=Role.TECHNICIAN)
        self.license = License.objects.create(
            owner=self.member, device_id=DEVICE, status=LicenseStatus.ACTIVE
        )
        self.stock = FirmwareImage.objects.create(
            device_model=DeviceModel.COMFAST_EW71_STOCK,
            version="2.6.1.6",
            original_filename="CF-EW71-stock-PUYA.bin",
            file=ContentFile(STOCK_BYTES, name="stock.bin"),
        )

    def _request(self, user=None, **body):
        if user is not None:
            self.client.force_login(user)
        payload = {"license_key": self.license.license_key, "device_id": DEVICE, **body}
        return self.client.post("/api/downloads/stock/", payload, content_type="application/json")

    def test_active_license_on_this_device_gets_the_image(self):
        response = self._request(self.tech)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(b"".join(response.streaming_content), STOCK_BYTES)
        self.assertEqual(response["X-Firmware-Version"], "2.6.1.6")
        entry = ActivityEntry.objects.get(verb=ActivityVerb.STOCK_FIRMWARE_ISSUED)
        self.assertEqual(entry.actor, self.tech)
        self.assertIn(DEVICE, entry.detail)

    def test_sign_in_is_required(self):
        self.assertIn(self._request().status_code, (401, 403))

    def test_another_device_is_refused(self):
        response = self._request(self.tech, device_id="8C:3D:16:0A:81:39")
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["reason"], "not_found")

    def test_unknown_key_is_refused(self):
        response = self._request(self.tech, license_key="NOPE")
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["reason"], "not_found")

    def test_unbound_license_is_refused(self):
        self.license.device_id = ""
        self.license.save()
        response = self._request(self.tech, device_id="")
        self.assertEqual(response.status_code, 400)

    def test_inactive_statuses_are_refused(self):
        for license_status in (LicenseStatus.SUSPENDED, LicenseStatus.EXPIRED, LicenseStatus.REVOKED):
            with self.subTest(license_status=license_status):
                self.license.status = license_status
                self.license.save()
                response = self._request(self.tech)
                self.assertEqual(response.status_code, 403)
                self.assertEqual(
                    response.json(), {"allowed": False, "reason": "not_active", "status": license_status}
                )

    def test_active_but_past_expiry_is_refused_without_changing_the_license(self):
        self.license.expires_at = timezone.now() - datetime.timedelta(days=1)
        self.license.save()
        response = self._request(self.tech)
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["status"], LicenseStatus.EXPIRED)
        self.license.refresh_from_db()
        self.assertEqual(self.license.status, LicenseStatus.ACTIVE)

    def test_nothing_published_is_a_404(self):
        self.stock.is_active = False
        self.stock.save()
        self.assertEqual(self._request(self.tech).status_code, 404)

    def test_csrf_is_enforced_for_the_session(self):
        client = Client(enforce_csrf_checks=True)
        client.force_login(self.tech)
        payload = {"license_key": self.license.license_key, "device_id": DEVICE}
        response = client.post("/api/downloads/stock/", payload, content_type="application/json")
        self.assertEqual(response.status_code, 403)
        self.assertFalse(ActivityEntry.objects.filter(verb=ActivityVerb.STOCK_FIRMWARE_ISSUED).exists())

    def test_stock_is_hidden_from_member_downloads(self):
        self.client.force_login(self.member)
        response = self.client.get("/api/downloads/", {"device_model": DeviceModel.COMFAST_EW71_STOCK})
        self.assertEqual(response.json(), [])

    def test_stock_is_not_served_to_routers(self):
        response = self.client.get("/api/downloads/latest/", {"device_model": DeviceModel.COMFAST_EW71_STOCK})
        self.assertEqual(response.status_code, 404)

    def test_stock_file_link_is_admin_and_technician_only(self):
        url = f"/api/downloads/images/{self.stock.pk}/file/"
        self.assertEqual(self.client.get(url).status_code, 404)
        self.client.force_login(self.member)
        self.assertEqual(self.client.get(url).status_code, 404)
        for user in (self.tech, self.admin):
            self.client.force_login(user)
            response = self.client.get(url)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(b"".join(response.streaming_content), STOCK_BYTES)

    def test_technician_downloads_list_stock(self):
        self.client.force_login(self.tech)
        response = self.client.get("/api/downloads/", {"device_model": DeviceModel.COMFAST_EW71_STOCK})
        self.assertEqual([row["id"] for row in response.json()], [self.stock.pk])

    def test_member_cannot_use_the_tool_even_for_their_own_active_license(self):
        response = self._request(self.member)
        self.assertEqual(response.status_code, 403)
        self.assertNotIn("allowed", response.json())
        self.assertEqual(self._release(self.member).status_code, 403)
        self.license.refresh_from_db()
        self.assertEqual(self.license.device_id, DEVICE)

    def test_admin_can_use_the_tool(self):
        self.assertEqual(self._request(self.admin).status_code, 200)

    def _release(self, user=None, **body):
        if user is not None:
            self.client.force_login(user)
        payload = {"license_key": self.license.license_key, "device_id": DEVICE, **body}
        return self.client.post("/api/downloads/stock/release/", payload, content_type="application/json")

    @mock.patch("accounts.mailer._dispatch_email")
    def test_release_frees_the_license_and_alerts(self, dispatch):
        AlertRecipient.objects.create(email="alerts@example.com")
        response = self._release(self.tech)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"released": True})
        self.license.refresh_from_db()
        self.assertEqual(self.license.device_id, "")
        self.assertEqual(self.license.status, LicenseStatus.ACTIVE)
        self.assertEqual(self.license.owner, self.member)
        entry = ActivityEntry.objects.get(verb=ActivityVerb.MACHINE_RETURNED_TO_STOCK)
        self.assertEqual(entry.actor, self.tech)
        self.assertIn(DEVICE, entry.detail)
        dispatch.assert_called_once()
        self.assertEqual(dispatch.call_args.kwargs["recipient"], "alerts@example.com")
        self.assertIn("returned to stock", dispatch.call_args.kwargs["subject"].lower())

    @mock.patch("accounts.mailer._dispatch_email")
    def test_issuing_the_image_alerts_too(self, dispatch):
        AlertRecipient.objects.create(email="alerts@example.com")
        self.assertEqual(self._request(self.tech).status_code, 200)
        dispatch.assert_called_once()

    def test_released_license_can_be_activated_again(self):
        self._release(self.tech)
        # The router that went to stock no longer matches; neither does a
        # second release or a stock request for it.
        self.assertEqual(self._release(self.tech).status_code, 403)
        self.assertEqual(self._request(self.tech).status_code, 403)
        self.assertEqual(
            self.client.post(
                "/api/licenses/validate/",
                {"license_key": self.license.license_key, "device_id": DEVICE},
                content_type="application/json",
            ).status_code,
            404,
        )

    def test_release_needs_the_exact_pair(self):
        response = self._release(self.tech, device_id="8C:3D:16:0A:81:39")
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json(), {"released": False, "reason": "not_found"})
        self.license.refresh_from_db()
        self.assertEqual(self.license.device_id, DEVICE)

    def test_admin_images_page_lists_stock(self):
        self.client.force_login(self.admin)
        response = self.client.get("/api/downloads/images/", {"device_model": DeviceModel.COMFAST_EW71_STOCK})
        self.assertEqual([row["id"] for row in response.json()], [self.stock.pk])

    def test_other_models_stay_public(self):
        router_fw = FirmwareImage.objects.create(
            device_model=DeviceModel.COMFAST_EW71, version="1.0.33", file=ContentFile(b"fw", name="fw.bin")
        )
        self.assertEqual(self.client.get(f"/api/downloads/images/{router_fw.pk}/file/").status_code, 200)
        self.client.force_login(self.member)
        rows = self.client.get("/api/downloads/").json()
        self.assertEqual([row["id"] for row in rows], [router_fw.pk])


class TechnicianRoleTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(email="a@example.com", password="x", role=Role.ADMIN)
        self.member = User.objects.create_user(email="m@example.com", password="x", role=Role.MEMBER)

    def test_admin_can_make_a_member_a_technician(self):
        self.client.force_login(self.admin)
        response = self.client.patch(
            f"/api/members/{self.member.pk}/", {"role": "technician"}, content_type="application/json"
        )
        self.assertEqual(response.status_code, 200)
        self.member.refresh_from_db()
        self.assertEqual(self.member.role, Role.TECHNICIAN)
        self.assertFalse(self.member.is_staff)

    def test_last_admin_cannot_become_a_technician(self):
        self.client.force_login(self.admin)
        response = self.client.patch(
            f"/api/members/{self.admin.pk}/", {"role": "technician"}, content_type="application/json"
        )
        self.assertNotEqual(response.status_code, 200)
        self.admin.refresh_from_db()
        self.assertEqual(self.admin.role, Role.ADMIN)

    def test_technician_has_no_admin_area(self):
        tech = User.objects.create_user(email="t@example.com", password="x", role=Role.TECHNICIAN)
        self.client.force_login(tech)
        self.assertEqual(self.client.get("/api/members/").status_code, 403)
        self.assertEqual(self.client.get("/api/downloads/images/").status_code, 403)
