"""Passkey login (Face ID, Touch ID, fingerprint, Windows Hello).

The face or fingerprint never leaves the device. The device keeps a private key
and signs a one-time challenge; this server only stores the public key, which
cannot be used to log in. Signatures are checked by the ``webauthn`` library.
"""

from __future__ import annotations

import hashlib
import hmac
import ipaddress
import json
import secrets
import time
from dataclasses import dataclass
from datetime import datetime
from typing import Any
from urllib.parse import urlsplit

from sqlalchemy import select, update
from sqlalchemy.orm import Session
from webauthn import (
    generate_authentication_options,
    generate_registration_options,
    options_to_json,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url
from webauthn.helpers.cose import COSEAlgorithmIdentifier
from webauthn.helpers.exceptions import WebAuthnException
from webauthn.helpers.structs import (
    AuthenticatorAttachment,
    AuthenticatorSelectionCriteria,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

from .database import Passkey

SITE_NAME = "財務居"
# One household shares one login, so every passkey belongs to the same user.
USER_HANDLE = b"finance-home-owner"
CHALLENGE_SECONDS = 5 * 60
MAX_CREDENTIAL_CHARS = 20_000
_PURPOSES = {"register": b"r", "login": b"l"}
_BODY_LENGTH = 1 + 8 + 16
_ALGORITHMS = [
    COSEAlgorithmIdentifier.ECDSA_SHA_256,  # Apple, Google
    COSEAlgorithmIdentifier.RSASSA_PKCS1_v1_5_SHA_256,  # Windows Hello
]


class PasskeyError(ValueError):
    """The passkey answer cannot be trusted. Details go to no one but the tests."""


@dataclass(frozen=True)
class Site:
    origin: str
    rp_id: str


def site_for(origin: str | None, allowed_origins: list[str]) -> Site | None:
    """The website this request came from, if it is ours and can use passkeys."""
    if not origin or origin not in allowed_origins:
        return None
    parts = urlsplit(origin)
    host = parts.hostname or ""
    try:
        ipaddress.ip_address(host)
        return None  # browsers refuse passkeys for bare IP addresses
    except ValueError:
        pass
    if parts.scheme != "https" and host != "localhost":
        return None
    return Site(origin=origin, rp_id=host) if host else None


def _signature(secret: str, body: bytes) -> bytes:
    return hmac.new(
        secret.encode("utf-8"), b"finance-home:passkey-challenge:" + body, hashlib.sha256
    ).digest()


def make_challenge(secret: str, purpose: str, now: float | None = None) -> bytes:
    """A random challenge that carries its own purpose and time, signed by us.

    Nothing is stored when a login starts, so strangers cannot fill the database.
    """
    issued_ms = int((time.time() if now is None else now) * 1000)
    body = _PURPOSES[purpose] + issued_ms.to_bytes(8, "big") + secrets.token_bytes(16)
    return body + _signature(secret, body)


def read_challenge(
    secret: str, purpose: str, credential: dict[str, Any], now: float | None = None
) -> tuple[bytes, int]:
    """Return the challenge the device signed and when we issued it."""
    try:
        client_data = json.loads(base64url_to_bytes(credential["response"]["clientDataJSON"]))
        challenge = base64url_to_bytes(client_data["challenge"])
    except (KeyError, TypeError, ValueError, AttributeError) as cause:
        raise PasskeyError("unreadable answer") from cause
    body, signature = challenge[:_BODY_LENGTH], challenge[_BODY_LENGTH:]
    if not hmac.compare_digest(signature, _signature(secret, body)):
        raise PasskeyError("not our challenge")
    if body[:1] != _PURPOSES[purpose]:
        raise PasskeyError("challenge was issued for something else")
    issued_ms = int.from_bytes(body[1:9], "big")
    age = (time.time() if now is None else now) * 1000 - issued_ms
    if not 0 <= age <= CHALLENGE_SECONDS * 1000:
        raise PasskeyError("challenge expired")
    return challenge, issued_ms


def _check_size(credential: dict[str, Any]) -> None:
    if len(json.dumps(credential)) > MAX_CREDENTIAL_CHARS:
        raise PasskeyError("answer too large")


def has_passkey(db: Session, site: Site) -> bool:
    return db.scalar(select(Passkey.id).where(Passkey.rp_id == site.rp_id).limit(1)) is not None


def registration_options(db: Session, site: Site, secret: str) -> dict[str, Any]:
    known = db.scalars(select(Passkey.credential_id).where(Passkey.rp_id == site.rp_id)).all()
    options = generate_registration_options(
        rp_id=site.rp_id,
        rp_name=SITE_NAME,
        user_id=USER_HANDLE,
        user_name=SITE_NAME,
        user_display_name=SITE_NAME,
        challenge=make_challenge(secret, "register"),
        timeout=CHALLENGE_SECONDS * 1000,
        authenticator_selection=AuthenticatorSelectionCriteria(
            authenticator_attachment=AuthenticatorAttachment.PLATFORM,
            resident_key=ResidentKeyRequirement.REQUIRED,
            user_verification=UserVerificationRequirement.REQUIRED,
        ),
        exclude_credentials=[
            PublicKeyCredentialDescriptor(id=base64url_to_bytes(item)) for item in known
        ],
        supported_pub_key_algs=_ALGORITHMS,
    )
    return json.loads(options_to_json(options))


def register(
    db: Session, site: Site, secret: str, credential: dict[str, Any], name: str
) -> Passkey:
    _check_size(credential)
    challenge, _ = read_challenge(secret, "register", credential)
    try:
        verified = verify_registration_response(
            credential=credential,
            expected_challenge=challenge,
            expected_rp_id=site.rp_id,
            expected_origin=site.origin,
            require_user_verification=True,
            supported_pub_key_algs=_ALGORITHMS,
        )
    except (WebAuthnException, ValueError, KeyError, TypeError, AttributeError) as cause:
        raise PasskeyError("registration refused") from cause
    credential_id = bytes_to_base64url(verified.credential_id)
    if db.scalar(select(Passkey.id).where(Passkey.credential_id == credential_id)):
        raise PasskeyError("already registered")
    passkey = Passkey(
        credential_id=credential_id,
        public_key=bytes_to_base64url(verified.credential_public_key),
        sign_count=verified.sign_count,
        rp_id=site.rp_id,
        name=name.strip()[:40] or "這台裝置",
    )
    db.add(passkey)
    db.commit()
    return passkey


def login_options(site: Site, secret: str) -> dict[str, Any]:
    """Ask for any passkey of this site. The list of known ones is not given away."""
    options = generate_authentication_options(
        rp_id=site.rp_id,
        challenge=make_challenge(secret, "login"),
        timeout=CHALLENGE_SECONDS * 1000,
        user_verification=UserVerificationRequirement.REQUIRED,
    )
    return json.loads(options_to_json(options))


def login(db: Session, site: Site, secret: str, credential: dict[str, Any]) -> Passkey:
    _check_size(credential)
    challenge, issued_ms = read_challenge(secret, "login", credential)
    passkey = db.scalar(
        select(Passkey).where(
            Passkey.credential_id == str(credential.get("id", "")),
            Passkey.rp_id == site.rp_id,
        )
    )
    if not passkey:
        raise PasskeyError("unknown passkey")
    try:
        verified = verify_authentication_response(
            credential=credential,
            expected_challenge=challenge,
            expected_rp_id=site.rp_id,
            expected_origin=site.origin,
            credential_public_key=base64url_to_bytes(passkey.public_key),
            credential_current_sign_count=passkey.sign_count,
            require_user_verification=True,
        )
    except (WebAuthnException, ValueError, KeyError, TypeError, AttributeError) as cause:
        raise PasskeyError("login refused") from cause
    # Each answer works once: a passkey only accepts challenges newer than the last
    # one it used. One conditional UPDATE, so two copies sent at once cannot both win.
    accepted = db.execute(
        update(Passkey)
        .where(Passkey.id == passkey.id, Passkey.last_challenge_ms < issued_ms)
        .values(
            sign_count=verified.new_sign_count,
            last_challenge_ms=issued_ms,
            last_used_at=datetime.utcnow(),
        )
        .execution_options(synchronize_session=False)
    )
    if accepted.rowcount != 1:
        db.rollback()
        raise PasskeyError("answer was already used")
    db.commit()
    return passkey
