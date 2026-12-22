"""Face ID (passkey) login, played through with a software device that really signs."""

from __future__ import annotations

import hashlib
import json
import time
from types import SimpleNamespace

import cbor2
import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, create_mock_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url

from app import main as main_module
from app import passkeys
from app.database import Base, Passkey, get_db
from app.services import export_backup

SITE = "https://finance.example.test"
SECRET = "test-signing-secret"


class Phone:
    """Stands in for an iPhone: keeps a private key and signs what the site asks."""

    def __init__(self, rp_id: str = "finance.example.test"):
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.id = hashlib.sha256(str(id(self)).encode()).digest()
        self.rp_id = rp_id

    def _authenticator_data(self, flags: int, count: int) -> bytes:
        return hashlib.sha256(self.rp_id.encode()).digest() + bytes([flags]) + count.to_bytes(4, "big")

    @staticmethod
    def _client_data(kind: str, options: dict, origin: str) -> bytes:
        return json.dumps({"type": kind, "challenge": options["challenge"], "origin": origin}).encode()

    def register(self, options: dict, origin: str = SITE, verified: bool = True) -> dict:
        numbers = self.key.public_key().public_numbers()
        cose = cbor2.dumps({1: 2, 3: -7, -1: 1, -2: numbers.x.to_bytes(32, "big"), -3: numbers.y.to_bytes(32, "big")})
        # present, (face checked), key included
        auth = self._authenticator_data(0x41 | (0x04 if verified else 0), 0)
        auth += bytes(16) + len(self.id).to_bytes(2, "big") + self.id + cose
        return self._answer({
            "clientDataJSON": bytes_to_base64url(self._client_data("webauthn.create", options, origin)),
            "attestationObject": bytes_to_base64url(cbor2.dumps({"fmt": "none", "attStmt": {}, "authData": auth})),
        })

    def sign(self, options: dict, origin: str = SITE, verified: bool = True, count: int = 0) -> dict:
        client_data = self._client_data("webauthn.get", options, origin)
        auth = self._authenticator_data(0x01 | (0x04 if verified else 0), count)
        signature = self.key.sign(auth + hashlib.sha256(client_data).digest(), ec.ECDSA(hashes.SHA256()))
        return self._answer({
            "clientDataJSON": bytes_to_base64url(client_data),
            "authenticatorData": bytes_to_base64url(auth),
            "signature": bytes_to_base64url(signature),
        })

    def _answer(self, response: dict) -> dict:
        return {"id": bytes_to_base64url(self.id), "rawId": bytes_to_base64url(self.id), "type": "public-key", "response": response}


@pytest.fixture()
def site(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(main_module, "FINANCE_REQUIRE_AUTH", True)
    monkeypatch.setattr(main_module, "IS_RENDER_DEPLOYMENT", False)
    monkeypatch.setattr(main_module, "FINANCE_APP_PASSWORD", "test-password")
    monkeypatch.setattr(main_module, "FINANCE_AUTH_SECRET_CONFIGURED", SECRET)
    monkeypatch.setattr(main_module, "FINANCE_AUTH_SECRET", SECRET)
    monkeypatch.setattr(main_module, "configured_origins", [SITE])
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    make_session = sessionmaker(bind=engine, expire_on_commit=False)

    def session():
        with make_session() as db:
            yield db

    main_module.app.dependency_overrides[get_db] = session
    client = TestClient(main_module.app, headers={"Origin": SITE})
    token = client.post("/api/auth/login", json={"password": "test-password"}).json()["token"]
    owner = {"Authorization": f"Bearer {token}"}

    def add(phone: Phone, name: str = "iPhone", **kwargs):
        options = client.post("/api/auth/passkeys/options", headers=owner).json()
        return client.post(
            "/api/auth/passkeys", headers=owner,
            json={"credential": phone.register(options, **kwargs), "name": name},
        )

    def ask() -> dict:
        return client.post("/api/auth/passkey/options").json()

    def send(credential: dict, **kwargs):
        return client.post("/api/auth/passkey/login", json={"credential": credential}, **kwargs)

    yield SimpleNamespace(client=client, owner=owner, add=add, ask=ask, send=send, session=make_session)
    main_module.app.dependency_overrides.pop(get_db, None)


def test_a_registered_phone_logs_in_without_the_password(site):
    assert site.ask() == {"available": False, "options": None}
    phone = Phone()
    added = site.add(phone)
    assert added.status_code == 201
    assert added.json()["name"] == "iPhone"

    asked = site.ask()
    assert asked["available"] is True
    assert asked["options"]["userVerification"] == "required"
    # A stranger on the login page does not learn which passkeys exist.
    assert asked["options"].get("allowCredentials", []) == []

    entered = site.send(phone.sign(asked["options"]))
    assert entered.status_code == 200
    assert entered.json()["passkey_id"] == added.json()["id"]
    session = {"Authorization": f"Bearer {entered.json()['token']}"}
    assert site.client.get("/api/auth/status", headers=session).json()["authenticated"] is True
    listed = site.client.get("/api/auth/passkeys", headers=session).json()
    assert listed["supported"] is True
    assert listed["items"][0]["last_used_at"]


def test_only_someone_logged_in_can_add_list_or_remove_a_device(site):
    assert site.client.post("/api/auth/passkeys/options").status_code == 401
    assert site.client.post("/api/auth/passkeys", json={"credential": {}}).status_code == 401
    assert site.client.get("/api/auth/passkeys").status_code == 401
    phone = Phone()
    number = site.add(phone).json()["id"]
    assert site.client.delete(f"/api/auth/passkeys/{number}").status_code == 401

    assert site.client.delete(f"/api/auth/passkeys/{number}", headers=site.owner).status_code == 200
    assert site.ask()["available"] is False
    options = passkeys.login_options(passkeys.Site(SITE, "finance.example.test"), SECRET)
    assert site.send(phone.sign(options)).status_code == 401
    assert site.client.delete(f"/api/auth/passkeys/{number}", headers=site.owner).status_code == 404


def test_the_same_answer_cannot_be_used_twice(site):
    phone = Phone()
    site.add(phone)
    first, second = site.ask()["options"], None
    time.sleep(0.002)
    second = site.ask()["options"]
    answer = phone.sign(second)
    assert site.send(answer).status_code == 200
    assert site.send(answer).status_code == 401
    # An older question is worthless once a newer one was answered.
    assert site.send(phone.sign(first)).status_code == 401


def test_a_stolen_or_forged_answer_is_refused(site):
    phone = Phone()
    site.add(phone)
    options = site.ask()["options"]

    thief = Phone()
    thief.id = phone.id  # knows the passkey's number, not its key
    assert site.send(thief.sign(options)).status_code == 401
    assert site.send(Phone().sign(options)).status_code == 401  # never registered
    assert site.send(phone.sign(options, origin="https://evil.example")).status_code == 401
    assert site.send(phone.sign(options, verified=False)).status_code == 401  # face not checked
    own = {**options, "challenge": bytes_to_base64url(b"l" + bytes(56))}
    assert site.send(phone.sign(own)).status_code == 401  # a question we never asked
    for broken in ({}, {"response": None}, {"response": {"clientDataJSON": 5}}, {"id": phone.id.hex(), "response": {"clientDataJSON": "e30"}}, {"x": "y" * 30_000}):
        assert site.send(broken).status_code == 401
    # Nothing above used the question up for the real phone.
    assert site.send(phone.sign(options)).status_code == 200


def test_a_question_expires_and_only_fits_its_own_purpose(site, monkeypatch):
    phone = Phone()
    site.add(phone)
    wrong_purpose = site.client.post("/api/auth/passkeys/options", headers=site.owner).json()
    assert site.send(phone.sign(wrong_purpose)).status_code == 401

    late = {"challenge": bytes_to_base64url(
        passkeys.make_challenge(SECRET, "login", now=time.time() - passkeys.CHALLENGE_SECONDS - 1)
    )}
    assert site.send(phone.sign(late)).status_code == 401
    future = {"challenge": bytes_to_base64url(passkeys.make_challenge(SECRET, "login", now=time.time() + 60))}
    assert site.send(phone.sign(future)).status_code == 401


def test_registration_needs_the_face_check_and_happens_once(site):
    phone = Phone()
    assert site.add(phone, verified=False).status_code == 400
    assert site.add(phone, origin="https://evil.example").status_code == 400
    assert site.add(phone).status_code == 201
    assert site.add(phone).status_code == 400
    options = site.client.post("/api/auth/passkeys/options", headers=site.owner).json()
    # The phone itself is told that it is already in.
    assert [item["id"] for item in options["excludeCredentials"]] == [bytes_to_base64url(phone.id)]
    assert options["authenticatorSelection"]["userVerification"] == "required"


def test_a_copied_device_is_noticed_by_its_counter(site):
    phone = Phone()
    site.add(phone)
    assert site.send(phone.sign(site.ask()["options"], count=5)).status_code == 200
    time.sleep(0.002)
    assert site.send(phone.sign(site.ask()["options"], count=5)).status_code == 401


def test_other_websites_and_password_free_mode_get_no_passkeys(site, monkeypatch):
    phone = Phone()
    site.add(phone)
    stranger = {"Origin": "https://evil.example"}
    assert site.client.post("/api/auth/passkey/options", headers=stranger).json()["available"] is False
    options = site.ask()["options"]
    assert site.send(phone.sign(options), headers=stranger).status_code == 409

    monkeypatch.setattr(main_module, "FINANCE_APP_PASSWORD", "")
    monkeypatch.setattr(main_module, "FINANCE_REQUIRE_AUTH", False)
    assert site.client.post("/api/auth/passkey/options").json()["available"] is False
    assert site.client.get("/api/auth/passkeys").json() == {"supported": False, "items": []}


@pytest.mark.parametrize(("origin", "works"), [
    ("https://finance.example.test", True),
    ("http://localhost:8011", True),
    ("http://finance.example.test", False),
    ("https://192.168.0.5", False),
    ("http://127.0.0.1:8011", False),
    (None, False),
])
def test_which_addresses_can_use_passkeys(origin, works):
    assert (passkeys.site_for(origin, [origin] if origin else []) is not None) is works
    assert passkeys.site_for(origin, ["https://other.example"]) is None


def test_the_database_and_backup_hold_nothing_that_could_log_in(site):
    phone = Phone()
    site.add(phone)
    with site.session() as db:
        row = db.scalar(select(Passkey))
        private = phone.key.private_numbers().private_value.to_bytes(32, "big")
        assert private not in base64url_to_bytes(row.public_key)
        assert row.credential_id not in json.dumps(export_backup(db), default=str)


def test_the_cloud_database_locks_the_table_when_it_is_created():
    # 2026-12-23: Supabase lets its public role write to new tables unless this is on.
    statements: list[str] = []
    cloud = create_mock_engine(
        "postgresql+psycopg://", lambda sql, *_, **__: statements.append(str(sql.compile(dialect=cloud.dialect)))
    )
    Base.metadata.create_all(cloud, checkfirst=False)
    created = next(i for i, sql in enumerate(statements) if "CREATE TABLE passkeys" in sql)
    assert statements[created + 1] == "ALTER TABLE passkeys ENABLE ROW LEVEL SECURITY"
