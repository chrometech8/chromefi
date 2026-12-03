import shutil
import tempfile

from django.core.files.base import ContentFile
from django.test import TestCase, override_settings

from accounts.models import Role, User
from downloads.models import DeviceModel, FirmwareImage
from licenses.models import License
from licenses.services import firmware_update_available


class FirmwareUpdateAvailableTests(TestCase):
    def test_numeric_versions_compare_part_by_part(self):
        self.assertIs(firmware_update_available("1.0.9", "1.0.18"), True)
        self.assertIs(firmware_update_available("1.0.18", "1.0.18"), False)
        self.assertIs(firmware_update_available("1.0.19", "1.0.18"), False)
        self.assertIs(firmware_update_available("2.0", "1.10"), False)

    def test_missing_parts_count_as_zero(self):
        self.assertIs(firmware_update_available("1.0", "1.0.1"), True)
        self.assertIs(firmware_update_available("1.0.0", "1.0"), False)

    def test_unreported_version_is_unknown(self):
        self.assertIsNone(firmware_update_available("", "1.0.18"))

    def test_nothing_published_flags_nothing(self):
        self.assertIs(firmware_update_available("1.0.18", ""), False)

    def test_non_numeric_falls_back_to_differs(self):
        self.assertIs(firmware_update_available("beta-3", "1.0.18"), True)
        self.assertIs(firmware_update_available("beta-3", "beta-3"), False)


class FirmwareVersionCheckInTests(TestCase):
    @classmethod
    def setUpClass(cls):
        # The published image is a real file: keep it out of the repo's media/.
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
        self.member = User.objects.create_user(email="m@example.com", password="x", role=Role.MEMBER)
        self.license = License.objects.create(owner=self.member, device_id="AA:BB:CC:DD:EE:01")
        FirmwareImage.objects.create(
            device_model=DeviceModel.COMFAST_EW71, version="1.0.20", file=ContentFile(b"x", name="fw.bin")
        )

    def _validate(self, **extra):
        body = {"license_key": self.license.license_key, "device_id": self.license.device_id, **extra}
        return self.client.post("/api/licenses/validate/", body, content_type="application/json")

    def test_reported_version_is_stored_and_flagged(self):
        self.assertEqual(self._validate(firmware_version="1.0.19").status_code, 200)
        self.client.force_login(self.member)
        (row,) = self.client.get("/api/licenses/mine/").json()
        self.assertEqual(row["firmwareVersion"], "1.0.19")
        self.assertEqual(row["latestFirmwareVersion"], "1.0.20")
        self.assertIs(row["updateAvailable"], True)

    def test_old_firmware_without_version_still_validates(self):
        response = self._validate()
        self.assertEqual(response.status_code, 200)
        self.assertIs(response.json()["valid"], True)

    def test_check_in_without_version_keeps_the_last_one(self):
        self._validate(firmware_version="1.0.20")
        self._validate()
        self.license.refresh_from_db()
        self.assertEqual(self.license.firmware_version, "1.0.20")

    def test_unsafe_version_is_rejected(self):
        self.assertEqual(self._validate(firmware_version="1.0; rm -rf /").status_code, 400)
