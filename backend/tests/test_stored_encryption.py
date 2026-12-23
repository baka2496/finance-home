"""Secrets that are already in the database must survive an upgrade of ``cryptography``.

The fixture was written by cryptography 45.0.7 with a throwaway key and made-up
values. If a new version cannot read it, it could not read the stored Binance keys,
the Gmail token or the statement passwords either: do not raise the pin.
"""

import base64
import json
from pathlib import Path

import pytest
from pypdf import _crypt_providers

from app.email_sync import _pdf_text
from app.services import decrypt_credential, encrypt_credential

OLD = json.loads(
    (Path(__file__).parent / "fixtures" / "encrypted_by_cryptography_45_0_7.json").read_text(
        encoding="utf-8"
    )
)


@pytest.fixture(autouse=True)
def throwaway_key(monkeypatch):
    monkeypatch.setenv("FINANCE_CREDENTIAL_SECRET", OLD["secret"])


@pytest.mark.parametrize("name", OLD["credentials"])
def test_credentials_encrypted_by_the_old_version_still_decrypt(name):
    stored = OLD["credentials"][name]
    assert decrypt_credential(stored["encrypted"]) == stored["value"]


@pytest.mark.parametrize("name", OLD["credentials"])
def test_new_credentials_keep_the_old_format(name):
    # The home PC and Render share one database and are not upgraded at the same
    # moment, so the old version must also be able to read what the new one writes.
    stored = OLD["credentials"][name]
    fresh = encrypt_credential(stored["value"])
    assert fresh.startswith("enc:v1:")
    assert len(fresh) == len(stored["encrypted"])
    raw = base64.urlsafe_b64decode(fresh.removeprefix("enc:v1:"))
    assert raw[0] == 0x80  # Fernet version byte
    assert decrypt_credential(fresh) == stored["value"]


def test_a_changed_credential_or_another_key_is_refused(monkeypatch):
    stored = OLD["credentials"]["binance_api_key"]["encrypted"]
    middle = len(stored) // 2
    changed = stored[:middle] + ("A" if stored[middle] != "A" else "B") + stored[middle + 1 :]
    with pytest.raises(ValueError, match="無法解密"):
        decrypt_credential(changed)
    monkeypatch.setenv("FINANCE_CREDENTIAL_SECRET", "another-throwaway-secret")
    with pytest.raises(ValueError, match="無法解密"):
        decrypt_credential(stored)


@pytest.mark.parametrize("algorithm", OLD["pdfs"])
def test_protected_statement_pdfs_still_open(algorithm):
    # Without a working "cryptography", pypdf silently falls back to a version that
    # cannot open AES-protected statements.
    assert _crypt_providers.crypt_provider[0] == "cryptography"
    content = base64.b64decode(OLD["pdfs"][algorithm])
    assert OLD["pdf_text"] in _pdf_text(content, OLD["pdf_password"])
    with pytest.raises(ValueError, match="正確的開啟密碼"):
        _pdf_text(content, "wrong")
