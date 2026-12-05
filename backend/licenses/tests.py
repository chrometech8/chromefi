import datetime
import shutil
import tempfile

from django.core.cache import cache
from django.core.files.base import ContentFile
from django.test import TestCase, override_settings
from django.utils import timezone

from accounts.models import Role, User
from activity_log.models import ActivityEntry, ActivityVerb
from downloads.models import DeviceModel, FirmwareImage
from licenses.models import DeviceTrialRecord, License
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

    def test_trial_row_shows_the_version_the_licensed_machine_runs_now(self):
        # Its trial record keeps the version from the day the trial began;
        # the license is what the router keeps reporting.
        admin = User.objects.create_user(email="a@example.com", password="x", role=Role.ADMIN)
        DeviceTrialRecord.objects.create(
            device_mac=self.license.device_id, trial_started_at=timezone.now(), firmware_version="1.0.12"
        )
        DeviceTrialRecord.objects.create(
            device_mac="AA:BB:CC:DD:EE:99", trial_started_at=timezone.now(), firmware_version="1.0.12"
        )
        self._validate(firmware_version="1.0.20")
        self.client.force_login(admin)
        rows = {row["deviceMac"]: row for row in self.client.get("/api/licenses/machines/trial/").json()}
        licensed = rows[self.license.device_id]
        self.assertEqual(licensed["firmwareVersion"], "1.0.20")
        self.assertIs(licensed["updateAvailable"], False)
        (active,) = self.client.get("/api/licenses/machines/active/").json()
        self.assertEqual(active["updateAvailable"], licensed["updateAvailable"])
        # No license yet: only the trial record knows a version.
        self.assertEqual(rows["AA:BB:CC:DD:EE:99"]["firmwareVersion"], "1.0.12")
        self.assertIs(rows["AA:BB:CC:DD:EE:99"]["updateAvailable"], True)


STATUS = {
    "uptime_secs": 3600,
    "load_1m": 0.42,
    "mem_total_kb": 124000,
    "mem_available_kb": 60000,
    "storage_total_kb": 8000,
    "storage_used_kb": 2000,
    "wifi_clients": 7,
    "active_sessions": 5,
    "wan_up": True,
    "wan_proto": "dhcp",
    "wan_ip": "192.168.1.20",
    "wan_uptime_secs": 3500,
    "coinslot_online": True,
    "portal_ok": True,
}


class HeartbeatAndRemoteUpdateTests(TestCase):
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
        self.member = User.objects.create_user(email="m@example.com", password="x", role=Role.MEMBER)
        self.other = User.objects.create_user(email="o@example.com", password="x", role=Role.MEMBER)
        self.license = License.objects.create(owner=self.member, device_id="AA:BB:CC:DD:EE:01")
        FirmwareImage.objects.create(
            device_model=DeviceModel.COMFAST_EW71, version="1.0.21", file=ContentFile(b"x", name="fw.bin")
        )

    def _beat(self, **extra):
        body = {
            "license_key": self.license.license_key,
            "device_id": self.license.device_id,
            "firmware_version": "1.0.20",
            "status": STATUS,
            **extra,
        }
        return self.client.post("/api/licenses/heartbeat/", body, content_type="application/json")

    def _request_update(self, user=None):
        self.client.force_login(user or self.member)
        return self.client.post(f"/api/licenses/{self.license.id}/firmware-update/")

    def _mine(self):
        self.client.force_login(self.member)
        return self.client.get("/api/licenses/mine/").json()[0]

    def test_heartbeat_stores_status_and_shows_it_to_the_owner(self):
        self.assertEqual(self._beat().json()["update"], None)
        row = self._mine()
        self.assertTrue(row["online"])
        self.assertEqual(row["deviceStatus"]["uptimeSecs"], 3600)
        self.assertEqual(row["deviceStatus"]["activeSessions"], 5)
        self.assertEqual(row["firmwareVersion"], "1.0.20")
        self.assertTrue(row["remoteUpdate"]["supported"])

    def test_heartbeat_with_wrong_device_is_rejected(self):
        response = self._beat(device_id="AA:BB:CC:DD:EE:99")
        self.assertEqual(response.status_code, 404)
        self.license.refresh_from_db()
        self.assertIsNone(self.license.last_heartbeat_at)

    def test_out_of_range_status_is_rejected(self):
        self.assertEqual(self._beat(status={**STATUS, "uptime_secs": -1}).status_code, 400)
        self.assertEqual(self._beat(status={**STATUS, "wan_proto": "<script>"}).status_code, 400)

    def test_unknown_status_fields_are_not_stored(self):
        self._beat(status={**STATUS, "evil": "x" * 5000})
        self.license.refresh_from_db()
        self.assertNotIn("evil", self.license.device_status)

    def test_update_needs_a_router_that_sends_heartbeats(self):
        response = self._request_update()
        self.assertEqual(response.status_code, 400)
        self.assertIn("can't take remote updates", response.json()["detail"])

    def test_update_flow_sent_once_then_done(self):
        self._beat()
        response = self._request_update()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["remoteUpdate"]["state"], "requested")

        self.assertEqual(self._beat().json()["update"], {"version": "1.0.21"})
        self.assertEqual(self._mine()["remoteUpdate"]["state"], "sent")
        # Never handed out twice, even while the router is still on the old version.
        self.assertEqual(self._beat().json()["update"], None)

        self._beat(firmware_version="1.0.21")
        row = self._mine()
        self.assertEqual(row["remoteUpdate"]["state"], "idle")
        self.assertEqual(row["remoteUpdate"]["error"], "")
        self.assertFalse(row["updateAvailable"])

    def test_router_reported_failure_is_kept_and_not_retried(self):
        self._beat()
        self._request_update()
        self._beat()
        self._beat(update_error="download failed")
        row = self._mine()
        self.assertEqual(row["remoteUpdate"]["state"], "idle")
        self.assertEqual(row["remoteUpdate"]["error"], "download failed")
        self.assertEqual(self._beat().json()["update"], None)

    def test_update_that_never_lands_times_out(self):
        self._beat()
        self._request_update()
        self._beat()
        License.objects.filter(pk=self.license.pk).update(
            update_sent_at=timezone.now() - datetime.timedelta(hours=1)
        )
        self._beat()
        self.assertIn("didn't finish updating", self._mine()["remoteUpdate"]["error"])

    def test_cancel_before_the_router_picks_it_up(self):
        self._beat()
        self._request_update()
        response = self.client.delete(f"/api/licenses/{self.license.id}/firmware-update/")
        self.assertEqual(response.json()["remoteUpdate"]["state"], "idle")
        self.assertEqual(self._beat().json()["update"], None)

    def test_cannot_cancel_once_sent(self):
        self._beat()
        self._request_update()
        self._beat()
        response = self.client.delete(f"/api/licenses/{self.license.id}/firmware-update/")
        self.assertEqual(response.status_code, 409)

    def test_up_to_date_machine_cannot_be_updated(self):
        self._beat(firmware_version="1.0.21")
        self.assertEqual(self._request_update().status_code, 400)

    def test_only_owner_or_admin_can_request(self):
        self._beat()
        self.assertEqual(self._request_update(self.other).status_code, 404)
        admin = User.objects.create_user(email="a@chromedia.com", password="x", role=Role.ADMIN)
        self.assertEqual(self._request_update(admin).status_code, 200)

    def test_request_is_logged_once(self):
        from activity_log.models import ActivityEntry, ActivityVerb

        self._beat()
        self._request_update()
        self._request_update()
        self.assertEqual(ActivityEntry.objects.filter(verb=ActivityVerb.FIRMWARE_UPDATE_REQUESTED).count(), 1)

    def test_old_firmware_reports_nothing(self):
        row = self._mine()
        self.assertFalse(row["online"])
        self.assertIsNone(row["deviceStatus"])
        self.assertFalse(row["remoteUpdate"]["supported"])


# What firmware 1.0.22+ adds to STATUS (device-status.sh).
HEALTHY = {
    **STATUS,
    "cpu_pct": 12,
    "cpu_count": 1,
    "oom_kills": 0,
    "dhcp_leases": 10,
    "dhcp_pool_size": 150,
    "wan_carrier": True,
    "firewall_ok": True,
    "guard_ok": True,
    "dns_ok": True,
}


class MachineIssuesTests(TestCase):
    def setUp(self):
        self.member = User.objects.create_user(email="m@example.com", password="x", role=Role.MEMBER)
        self.license = License.objects.create(owner=self.member, device_id="AA:BB:CC:DD:EE:01")

    def _beat(self, status):
        response = self.client.post(
            "/api/licenses/heartbeat/",
            {
                "license_key": self.license.license_key,
                "device_id": self.license.device_id,
                "firmware_version": "1.0.22",
                "status": status,
            },
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)

    def _issues(self):
        self.client.force_login(self.member)
        return {i["code"]: i["severity"] for i in self.client.get("/api/licenses/mine/").json()[0]["issues"]}

    def test_healthy_machine_has_no_issues_and_new_fields_are_shown(self):
        self._beat(HEALTHY)
        self.assertEqual(self._issues(), {})
        self.client.force_login(self.member)
        status = self.client.get("/api/licenses/mine/").json()[0]["deviceStatus"]
        self.assertEqual((status["cpuPct"], status["dhcpPoolSize"], status["dnsOk"]), (12, 150, True))

    def test_resource_thresholds(self):
        self._beat({**HEALTHY, "mem_available_kb": 10000, "cpu_pct": 95, "load_1m": 1.4, "oom_kills": 2})
        self.assertEqual(
            self._issues(), {"low_memory": "critical", "high_cpu": "critical", "out_of_memory": "warning"}
        )
        # A one-second CPU spike without sustained load is only a warning.
        self._beat({**HEALTHY, "mem_available_kb": 20000, "cpu_pct": 95, "load_1m": 0.3})
        self.assertEqual(self._issues(), {"low_memory": "warning", "high_cpu": "warning"})

    def test_network_and_service_issues_critical_first(self):
        self._beat(
            {**HEALTHY, "dhcp_leases": 150, "dns_ok": False, "guard_ok": False, "coinslot_online": False,
             "storage_used_kb": 7000, "temp_c": 80}
        )
        self.client.force_login(self.member)
        issues = self.client.get("/api/licenses/mine/").json()[0]["issues"]
        self.assertEqual(
            {i["code"]: i["severity"] for i in issues},
            {"dhcp_pool_full": "critical", "dns_down": "critical", "coinslot_offline": "critical",
             "guard_down": "warning", "storage_full": "warning", "hot": "warning"},
        )
        severities = [i["severity"] for i in issues]
        self.assertEqual(severities, sorted(severities, key=("critical", "warning").index))

    def test_old_firmware_combined_portal_flag(self):
        self._beat({**STATUS, "portal_ok": False})
        self.assertEqual(self._issues(), {"portal_down": "critical"})

    def test_offline_machine_reports_only_offline(self):
        self._beat({**HEALTHY, "dns_ok": False})
        License.objects.filter(pk=self.license.pk).update(
            last_heartbeat_at=timezone.now() - datetime.timedelta(minutes=10)
        )
        self.assertEqual(self._issues(), {"offline": "critical"})

    def test_out_of_range_values_are_rejected(self):
        response = self.client.post(
            "/api/licenses/heartbeat/",
            {"license_key": self.license.license_key, "device_id": self.license.device_id,
             "status": {**HEALTHY, "cpu_pct": 400}},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 400)


class MachineAliasTests(TestCase):
    """The machine alias: set at activation, editable on the Machines page
    and on the router, kept in step by the heartbeat."""

    def setUp(self):
        cache.clear()  # activation is rate limited per IP, and the count lives in the cache
        self.member = User.objects.create_user(email="m@example.com", password="pw-1234", role=Role.MEMBER)
        self.other = User.objects.create_user(email="o@example.com", password="x", role=Role.MEMBER)
        self.admin = User.objects.create_user(email="a@example.com", password="x", role=Role.ADMIN)
        self.license = License.objects.create(owner=self.member)
        self.mac = "AA:BB:CC:DD:EE:02"

    def _activate(self, **extra):
        body = {
            "license_key": self.license.license_key,
            "device_id": self.mac,
            "email": "m@example.com",
            "password": "pw-1234",
            **extra,
        }
        return self.client.post("/api/licenses/activate/", body, content_type="application/json")

    def _beat(self, **extra):
        body = {"license_key": self.license.license_key, "device_id": self.mac, **extra}
        return self.client.post("/api/licenses/heartbeat/", body, content_type="application/json")

    def _rename(self, alias, user=None):
        self.client.force_login(user or self.member)
        return self.client.patch(
            f"/api/licenses/{self.license.id}/alias/", {"alias": alias}, content_type="application/json"
        )

    def test_activation_sets_the_alias_and_returns_it(self):
        response = self._activate(alias="Branch 2 - Market")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["alias"], "Branch 2 - Market")
        self.license.refresh_from_db()
        self.assertEqual(self.license.alias, "Branch 2 - Market")

    def test_activation_without_an_alias_keeps_the_current_one(self):
        self.license.alias = "Sari-sari store"
        self.license.save()
        response = self._activate()
        self.assertEqual(response.json()["alias"], "Sari-sari store")
        self._activate(alias="")
        self.license.refresh_from_db()
        self.assertEqual(self.license.alias, "Sari-sari store")

    def test_rename_on_the_machines_page_reaches_the_router(self):
        self._activate(alias="Old name")
        response = self._rename("Plaza ñ #3")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["alias"], "Plaza ñ #3")
        # A heartbeat without a pending router edit gets it in the reply...
        self.assertEqual(self._beat().json()["alias"], "Plaza ñ #3")
        # ...and doesn't change it.
        self.license.refresh_from_db()
        self.assertEqual(self.license.alias, "Plaza ñ #3")

    def test_rename_on_the_router_reaches_the_manager(self):
        self._activate(alias="Old name")
        reply = self._beat(alias="Renamed on router").json()
        self.assertEqual(reply["alias"], "Renamed on router")
        self.client.force_login(self.member)
        self.assertEqual(self.client.get("/api/licenses/mine/").json()[0]["alias"], "Renamed on router")

    def test_renames_are_logged_once_from_either_side(self):
        self._activate(alias="Old name")
        self._rename("From the portal")
        self._rename("From the portal")  # unchanged: not logged again
        self._beat(alias="From the router")
        self._beat()  # no rename
        details = list(
            ActivityEntry.objects.filter(verb=ActivityVerb.MACHINE_RENAMED)
            .order_by("created_at", "id")
            .values_list("detail", flat=True)
        )
        self.assertEqual(
            details,
            ['"Old name" -> "From the portal"', '"From the portal" -> "From the router" (on the router)'],
        )

    def test_router_can_clear_the_alias(self):
        self._activate(alias="Old name")
        self.assertEqual(self._beat(alias="").json()["alias"], "")

    def test_only_the_owner_or_an_admin_can_rename(self):
        self._activate()
        self.assertEqual(self._rename("Mine now", user=self.other).status_code, 404)
        self.assertEqual(self._rename("By admin", user=self.admin).status_code, 200)
        self.license.refresh_from_db()
        self.assertEqual(self.license.alias, "By admin")

    def test_bad_aliases_are_refused(self):
        self._activate()
        self.assertEqual(self._rename('Say "hi"').status_code, 400)
        self.assertEqual(self._rename("back\\slash").status_code, 400)
        self.assertEqual(self._rename("tab\there").status_code, 400)
        self.assertEqual(self._rename("x" * 61).status_code, 400)
        self.assertEqual(self._beat(alias='bad"one').status_code, 400)
        self.assertEqual(self._activate(alias="x" * 61).status_code, 400)


class LicenseReuseTests(TestCase):
    """A license key works on one machine at a time: once a router has
    activated it, no other router can, until the owner releases it or it
    moves to a new owner - and then the old router loses it."""

    def setUp(self):
        cache.clear()  # activation is rate limited per IP, and the count lives in the cache
        self.member = User.objects.create_user(email="m@example.com", password="pw-1234", role=Role.MEMBER)
        self.buyer = User.objects.create_user(email="b@example.com", password="pw-5678", role=Role.MEMBER)
        self.license = License.objects.create(owner=self.member)
        self.mac_a = "AA:BB:CC:DD:EE:0A"
        self.mac_b = "AA:BB:CC:DD:EE:0B"

    def _activate(self, mac, *, key=None, email="m@example.com", password="pw-1234"):
        body = {
            "license_key": key or self.license.license_key,
            "device_id": mac,
            "email": email,
            "password": password,
        }
        return self.client.post("/api/licenses/activate/", body, content_type="application/json")

    def _validate(self, mac):
        body = {"license_key": self.license.license_key, "device_id": mac}
        return self.client.post("/api/licenses/validate/", body, content_type="application/json")

    def _beat(self, mac):
        body = {"license_key": self.license.license_key, "device_id": mac}
        return self.client.post("/api/licenses/heartbeat/", body, content_type="application/json")

    def test_a_used_key_cannot_be_activated_on_another_machine(self):
        self.assertEqual(self._activate(self.mac_a).status_code, 200)
        response = self._activate(self.mac_b)
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["reason"], "not_found")
        self.assertEqual(self._validate(self.mac_b).status_code, 404)
        self.assertEqual(self._beat(self.mac_b).status_code, 404)
        # The machine that claimed it is untouched.
        self.license.refresh_from_db()
        self.assertEqual(self.license.device_id, self.mac_a)
        self.assertTrue(self._validate(self.mac_a).json()["valid"])

    def test_the_same_machine_can_activate_again(self):
        # After a hard reset or a reflash the router asks again.
        self.assertEqual(self._activate(self.mac_a).status_code, 200)
        self.assertEqual(self._activate(self.mac_a).status_code, 200)

    def test_a_machine_holds_only_one_key(self):
        self.assertEqual(self._activate(self.mac_a).status_code, 200)
        second = License.objects.create(owner=self.member)
        response = self._activate(self.mac_a, key=second.license_key)
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["reason"], "device_already_licensed")
        second.refresh_from_db()
        self.assertEqual(second.device_id, "")

    def test_someone_elses_key_cannot_be_activated(self):
        response = self._activate(self.mac_a, email="b@example.com", password="pw-5678")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(self._activate(self.mac_a, password="wrong").status_code, 401)
        self.license.refresh_from_db()
        self.assertEqual(self.license.device_id, "")

    def test_unusable_keys_cannot_be_activated(self):
        for status in ("suspended", "revoked", "expired"):
            with self.subTest(status=status):
                License.objects.filter(pk=self.license.pk).update(status=status)
                response = self._activate(self.mac_a)
                self.assertEqual(response.status_code, 403)
                self.assertEqual(response.json()["reason"], status)
        self.license.refresh_from_db()
        self.assertEqual(self.license.device_id, "")

    def test_a_key_past_its_expiry_date_cannot_be_activated(self):
        # Still marked active: nothing has checked it in since it lapsed.
        License.objects.filter(pk=self.license.pk).update(
            expires_at=timezone.now() - datetime.timedelta(days=1)
        )
        response = self._activate(self.mac_a)
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["reason"], "expired")
        self.license.refresh_from_db()
        self.assertEqual(self.license.device_id, "")

    def test_releasing_moves_the_key_and_the_old_machine_loses_it(self):
        self.assertEqual(self._activate(self.mac_a).status_code, 200)
        self.client.force_login(self.member)
        self.assertEqual(self.client.post(f"/api/licenses/{self.license.id}/revoke/").status_code, 200)
        self.client.logout()
        self.assertEqual(self._validate(self.mac_a).status_code, 404)
        self.assertEqual(self._activate(self.mac_b).status_code, 200)
        # And it can't be pulled back to the first machine without
        # releasing it again.
        self.assertEqual(self._activate(self.mac_a).status_code, 404)
        self.assertEqual(self._validate(self.mac_a).status_code, 404)
        self.assertTrue(self._validate(self.mac_b).json()["valid"])

    def test_a_transferred_key_leaves_the_old_owners_machine(self):
        from licenses.services import accept_transfer_offer, create_transfer_offer

        self.assertEqual(self._activate(self.mac_a).status_code, 200)
        offer = create_transfer_offer(license_obj=self.license, to_user=self.buyer, created_by=self.member)
        accept_transfer_offer(offer=offer, accepting_user=self.buyer)
        self.assertEqual(self._validate(self.mac_a).status_code, 404)
        # The old owner can't take it back; the new owner can use it.
        self.assertEqual(self._activate(self.mac_a).status_code, 404)
        self.assertEqual(
            self._activate(self.mac_b, email="b@example.com", password="pw-5678").status_code, 200
        )


class RouterPasswordTests(TestCase):
    """The router admin password copy: sent by the heartbeat after a change
    on the router, stored encrypted, revealed one at a time to the owner or
    an admin."""

    def setUp(self):
        self.member = User.objects.create_user(email="m@example.com", password="x", role=Role.MEMBER)
        self.other = User.objects.create_user(email="o@example.com", password="x", role=Role.MEMBER)
        self.admin = User.objects.create_user(email="a@example.com", password="x", role=Role.ADMIN)
        self.mac = "AA:BB:CC:DD:EE:03"
        self.license = License.objects.create(owner=self.member, device_id=self.mac)

    def _beat(self, **extra):
        body = {"license_key": self.license.license_key, "device_id": self.mac, **extra}
        return self.client.post("/api/licenses/heartbeat/", body, content_type="application/json")

    def _reveal(self, user):
        self.client.force_login(user)
        return self.client.post(f"/api/licenses/{self.license.id}/router-password/")

    def test_heartbeat_stores_it_encrypted(self):
        response = self._beat(admin_password=" S3cret pass ")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["admin_password_saved"])
        self.license.refresh_from_db()
        self.assertNotIn("S3cret", self.license.router_admin_password)
        self.assertIsNotNone(self.license.router_admin_password_updated_at)
        # Kept exactly as typed, spaces included.
        self.assertEqual(self._reveal(self.member).json()["password"], " S3cret pass ")

    def test_a_heartbeat_without_it_keeps_the_copy(self):
        self._beat(admin_password="first")
        response = self._beat()
        self.assertFalse(response.json()["admin_password_saved"])
        self.assertEqual(self._reveal(self.member).json()["password"], "first")

    def test_never_in_the_machines_list(self):
        self._beat(admin_password="hunter2-router")
        self.client.force_login(self.member)
        body = self.client.get("/api/licenses/mine/").content.decode()
        self.assertNotIn("hunter2-router", body)
        self.assertIn("routerPasswordSavedAt", body)

    def test_only_the_owner_or_an_admin_can_reveal_it(self):
        self._beat(admin_password="pw")
        self.assertEqual(self._reveal(self.other).status_code, 404)
        self.assertEqual(self._reveal(self.admin).json()["password"], "pw")
        response = self._reveal(self.member)
        self.assertEqual(response.json()["password"], "pw")
        self.assertEqual(response["Cache-Control"], "no-store")
        self.client.logout()
        response = self.client.post(f"/api/licenses/{self.license.id}/router-password/")
        self.assertIn(response.status_code, (401, 403))

    def test_none_before_the_router_reports_one(self):
        self.assertIsNone(self._reveal(self.member).json()["password"])
        self.assertFalse(ActivityEntry.objects.filter(verb=ActivityVerb.ROUTER_PASSWORD_VIEWED).exists())

    def test_changes_and_reveals_are_logged_without_the_password(self):
        self._beat(admin_password="one")
        self._beat(admin_password="one")  # resent unchanged: not a change
        self._beat(admin_password="two")
        self._reveal(self.member)
        saved = ActivityEntry.objects.filter(verb=ActivityVerb.ROUTER_PASSWORD_SAVED)
        self.assertEqual(saved.count(), 2)
        viewed = ActivityEntry.objects.filter(verb=ActivityVerb.ROUTER_PASSWORD_VIEWED)
        self.assertEqual(viewed.count(), 1)
        for entry in ActivityEntry.objects.all():
            self.assertNotIn("two", entry.detail)
            self.assertNotIn("one", entry.detail)

    def test_unreadable_after_the_secret_key_changes(self):
        self._beat(admin_password="pw")
        with override_settings(SECRET_KEY="a-different-secret-key-for-this-test-only"):
            self.assertIsNone(self._reveal(self.member).json()["password"])

    def test_too_long_is_refused(self):
        self.assertEqual(self._beat(admin_password="x" * 129).status_code, 400)


class CoinslotSecretTests(TestCase):
    """The ESP32 coinslot shared secret copy: sent by the heartbeat until the
    Manager has it, stored encrypted, revealed one at a time to the owner or
    an admin."""

    SECRET = "Ab3dEf6hIj9kLm2nOp5q"

    def setUp(self):
        self.member = User.objects.create_user(email="m@example.com", password="x", role=Role.MEMBER)
        self.other = User.objects.create_user(email="o@example.com", password="x", role=Role.MEMBER)
        self.admin = User.objects.create_user(email="a@example.com", password="x", role=Role.ADMIN)
        self.mac = "AA:BB:CC:DD:EE:04"
        self.license = License.objects.create(owner=self.member, device_id=self.mac)

    def _beat(self, **extra):
        body = {"license_key": self.license.license_key, "device_id": self.mac, **extra}
        return self.client.post("/api/licenses/heartbeat/", body, content_type="application/json")

    def _reveal(self, user):
        self.client.force_login(user)
        return self.client.post(f"/api/licenses/{self.license.id}/coinslot-secret/")

    def test_heartbeat_stores_it_encrypted(self):
        response = self._beat(shared_secret=self.SECRET)
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["shared_secret_saved"])
        self.assertTrue(response.json()["shared_secret_on_record"])
        self.license.refresh_from_db()
        self.assertNotIn(self.SECRET, self.license.coinslot_shared_secret)
        self.assertIsNotNone(self.license.coinslot_shared_secret_updated_at)
        self.assertEqual(self._reveal(self.member).json()["secret"], self.SECRET)

    def test_a_heartbeat_without_it_keeps_the_copy(self):
        self.assertFalse(self._beat().json()["shared_secret_on_record"])
        self._beat(shared_secret=self.SECRET)
        body = self._beat().json()
        self.assertFalse(body["shared_secret_saved"])
        self.assertTrue(body["shared_secret_on_record"])
        self.assertEqual(self._reveal(self.member).json()["secret"], self.SECRET)

    def test_never_in_the_machines_list(self):
        self._beat(shared_secret=self.SECRET)
        self.client.force_login(self.member)
        body = self.client.get("/api/licenses/mine/").content.decode()
        self.assertNotIn(self.SECRET, body)
        self.assertIn("coinslotSecretSavedAt", body)

    def test_only_the_owner_or_an_admin_can_reveal_it(self):
        self._beat(shared_secret=self.SECRET)
        self.assertEqual(self._reveal(self.other).status_code, 404)
        self.assertEqual(self._reveal(self.admin).json()["secret"], self.SECRET)
        response = self._reveal(self.member)
        self.assertEqual(response["Cache-Control"], "no-store")
        self.client.logout()
        response = self.client.post(f"/api/licenses/{self.license.id}/coinslot-secret/")
        self.assertIn(response.status_code, (401, 403))

    def test_none_before_the_router_reports_one(self):
        self.assertIsNone(self._reveal(self.member).json()["secret"])
        self.assertFalse(ActivityEntry.objects.filter(verb=ActivityVerb.COINSLOT_SECRET_VIEWED).exists())

    def test_changes_and_reveals_are_logged_without_the_secret(self):
        self._beat(shared_secret=self.SECRET)
        self._beat(shared_secret=self.SECRET)  # resent unchanged: not a change
        self._beat(shared_secret="Zz9yXx8wVv7uTt6sRr5q")
        self._reveal(self.member)
        self.assertEqual(ActivityEntry.objects.filter(verb=ActivityVerb.COINSLOT_SECRET_SAVED).count(), 2)
        self.assertEqual(ActivityEntry.objects.filter(verb=ActivityVerb.COINSLOT_SECRET_VIEWED).count(), 1)
        for entry in ActivityEntry.objects.all():
            self.assertNotIn(self.SECRET, entry.detail)
            self.assertNotIn("Zz9yXx8wVv7uTt6sRr5q", entry.detail)

    def test_after_the_secret_key_changes_the_router_is_asked_again(self):
        self._beat(shared_secret=self.SECRET)
        with override_settings(SECRET_KEY="a-different-secret-key-for-this-test-only"):
            self.assertIsNone(self._reveal(self.member).json()["secret"])
            self.assertFalse(self._beat().json()["shared_secret_on_record"])

    def test_unsafe_or_too_long_is_refused(self):
        self.assertEqual(self._beat(shared_secret="has space").status_code, 400)
        self.assertEqual(self._beat(shared_secret='quo"te').status_code, 400)
        self.assertEqual(self._beat(shared_secret="x" * 129).status_code, 400)
