"""Runs the real app against an in-memory MongoDB (mongomock-motor)."""
import os
import sys
from pathlib import Path

import pytest
from cryptography.fernet import Fernet

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ.setdefault("MONGO_URL", "mongodb://unused")
os.environ.setdefault("DB_NAME", "noxdock_test")
os.environ.setdefault("NOXDOCK_JWT_SECRET", "test-" + "x" * 40)
os.environ.setdefault("NOXDOCK_ENCRYPTION_KEY", Fernet.generate_key().decode())
os.environ.setdefault("NOXDOCK_SETUP_TOKEN", "setup-token-for-tests")
os.environ.setdefault("NOXDOCK_GATEWAY_SECRET", "gw-secret")
os.environ["JWT_SECRET"] = "clara-secret-that-noxdock-must-ignore-" + "y" * 10
os.environ["NOXDOCK_SYNC_LOOP"] = "0"
os.environ["NOXDOCK_CLOCK_LOOP"] = "0"
os.environ["NOXDOCK_MAIL_LOOP"] = "0"
os.environ["NOXDOCK_AGENT_LOOP"] = "0"
os.environ["NOXDOCK_ODOO_LOOP"] = "0"
os.environ["NOXDOCK_AGENT_INLINE"] = "1"
os.environ.setdefault("NOXDOCK_VAULT_KEY", Fernet.generate_key().decode())
os.environ["NOXDOCK_MANAGER_EMAIL"] = "yannick@koodh.com"

import motor.motor_asyncio  # noqa: E402
from mongomock_motor import AsyncMongoMockClient  # noqa: E402

motor.motor_asyncio.AsyncIOMotorClient = AsyncMongoMockClient

import core  # noqa: E402
import server  # noqa: E402


@pytest.fixture(autouse=True)
def fresh_db():
    core.set_db(core.client[f"t_{os.urandom(4).hex()}"])
    from realtime import hub
    hub.staff.clear(); hub.customers.clear()
    import auth_routes
    auth_routes._attempts.clear()
    yield


@pytest.fixture(autouse=True)
def _fresh_odoo_field_cache():
    """Which ir.attachment field holds the file is cached per Odoo: every test starts with its own Odoo."""
    import odoo
    odoo._att_field.clear()
    yield


@pytest.fixture(autouse=True)
def _clocked_in(request, monkeypatch):
    """Noxdock only opens for who is clocked in. Tests about something else count everyone as clocked in;
    @pytest.mark.clock_gate tests the real check."""
    if not request.node.get_closest_marker("clock_gate"):
        import clock

        async def yes(_staff_id):
            return True
        monkeypatch.setattr(clock, "clocked_in", yes)
    yield


def pytest_configure(config):
    config.addinivalue_line("markers", "clock_gate: with the real check that you are clocked in")
