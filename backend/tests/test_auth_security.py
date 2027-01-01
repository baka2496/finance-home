from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app import main as main_module


def configure_hosted_auth(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(main_module, "FINANCE_REQUIRE_AUTH", True)
    monkeypatch.setattr(main_module, "IS_RENDER_DEPLOYMENT", False)
    monkeypatch.setattr(main_module, "FINANCE_APP_PASSWORD", "test-password")
    monkeypatch.setattr(main_module, "FINANCE_AUTH_SECRET_CONFIGURED", "test-signing-secret")
    monkeypatch.setattr(main_module, "FINANCE_AUTH_SECRET", "test-signing-secret")


def test_hosted_runtime_requires_password_and_separate_signing_secret(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setattr(main_module, "FINANCE_REQUIRE_AUTH", True)
    monkeypatch.setattr(main_module, "IS_RENDER_DEPLOYMENT", False)
    monkeypatch.setattr(main_module, "FINANCE_APP_PASSWORD", "")
    monkeypatch.setattr(main_module, "FINANCE_AUTH_SECRET_CONFIGURED", "")

    with pytest.raises(RuntimeError, match="FINANCE_APP_PASSWORD, FINANCE_AUTH_SECRET"):
        main_module.validate_runtime_config()
    with pytest.raises(RuntimeError, match="FINANCE_APP_PASSWORD, FINANCE_AUTH_SECRET"):
        with TestClient(main_module.app):
            pass

    monkeypatch.setattr(main_module, "FINANCE_APP_PASSWORD", "configured-password")
    with pytest.raises(RuntimeError, match="FINANCE_AUTH_SECRET"):
        main_module.validate_runtime_config()


def test_hosted_api_is_fail_closed_and_reports_session_expiry(
    monkeypatch: pytest.MonkeyPatch,
):
    configure_hosted_auth(monkeypatch)
    client = TestClient(main_module.app)

    assert main_module.PUBLIC_API_PATHS == {
        "/api/health",
        "/api/auth/login",
        "/api/auth/status",
        "/api/auth/passkey/options",
        "/api/auth/passkey/login",
        "/api/automation/sync",
        "/api/email/gmail/callback",
    }

    assert client.get("/api/health").status_code == 200
    anonymous_status = client.get("/api/auth/status")
    assert anonymous_status.status_code == 200
    assert anonymous_status.json() == {
        "required": True,
        "authenticated": False,
        "session_expires_at": None,
        "data_location": "cloud",
    }
    assert client.get("/api/not-a-public-route").status_code == 401

    assert client.post("/api/auth/login", json={"password": "wrong"}).status_code == 401
    login = client.post("/api/auth/login", json={"password": "test-password"})
    assert login.status_code == 200
    assert login.json()["session_expires_at"]

    token = login.json()["token"]
    authenticated_status = client.get(
        "/api/auth/status",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert authenticated_status.status_code == 200
    assert authenticated_status.json()["authenticated"] is True
    assert authenticated_status.json()["session_expires_at"] == login.json()["session_expires_at"]


def test_missing_hosted_auth_config_never_opens_private_api(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setattr(main_module, "FINANCE_REQUIRE_AUTH", True)
    monkeypatch.setattr(main_module, "IS_RENDER_DEPLOYMENT", False)
    monkeypatch.setattr(main_module, "FINANCE_APP_PASSWORD", "")
    monkeypatch.setattr(main_module, "FINANCE_AUTH_SECRET_CONFIGURED", "")
    monkeypatch.setattr(main_module, "FINANCE_AUTH_SECRET", "")
    client = TestClient(main_module.app)

    response = client.get("/api/not-a-public-route")
    assert response.status_code == 503
    assert response.json() == {"detail": "伺服器登入保護尚未完成設定"}


def test_local_mode_remains_available_without_login(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(main_module, "FINANCE_REQUIRE_AUTH", False)
    monkeypatch.setattr(main_module, "IS_RENDER_DEPLOYMENT", False)
    monkeypatch.setattr(main_module, "FINANCE_APP_PASSWORD", "")
    monkeypatch.setattr(main_module, "FINANCE_AUTH_SECRET_CONFIGURED", "")
    monkeypatch.setattr(main_module, "FINANCE_AUTH_SECRET", "")
    client = TestClient(main_module.app)

    status = client.get("/api/auth/status")
    assert status.status_code == 200
    assert status.json() == {
        "required": False,
        "authenticated": True,
        "session_expires_at": None,
        "data_location": "local",
    }


def test_website_can_read_a_refused_login(monkeypatch: pytest.MonkeyPatch):
    """Without CORS headers a browser reports a 401 as "cannot reach the server"."""
    configure_hosted_auth(monkeypatch)
    client = TestClient(main_module.app)
    origin = main_module.DEFAULT_ALLOWED_ORIGINS[0]

    refused = client.get(
        "/api/accounts", headers={"Origin": origin, "Authorization": "Bearer expired"}
    )
    assert refused.status_code == 401
    assert refused.headers["access-control-allow-origin"] == origin

    stranger = client.get("/api/accounts", headers={"Origin": "https://example.com"})
    assert stranger.status_code == 401
    assert "access-control-allow-origin" not in stranger.headers

    monkeypatch.setattr(main_module, "FINANCE_APP_PASSWORD", "")
    unconfigured = client.get("/api/accounts", headers={"Origin": origin})
    assert unconfigured.status_code == 503
    assert unconfigured.headers["access-control-allow-origin"] == origin


def test_active_session_rolls_forward_after_refresh_window_and_never_refreshes_expired(
    monkeypatch: pytest.MonkeyPatch,
):
    """2027-01-02: active users stay signed in without re-typing passwords every 30 days."""
    configure_hosted_auth(monkeypatch)
    now = 1_800_000_000
    monkeypatch.setattr(main_module.time, "time", lambda: now)
    client = TestClient(main_module.app)
    origin = main_module.DEFAULT_ALLOWED_ORIGINS[0]

    login = client.post("/api/auth/login", json={"password": "test-password"})
    token = login.json()["token"]
    initial_exp = login.json()["session_expires_at"]

    # Immediately after login (< 1 day): no rotation yet
    early = client.get("/api/auth/status", headers={"Authorization": f"Bearer {token}", "Origin": origin})
    assert early.status_code == 200
    assert main_module.REFRESHED_AUTH_HEADER not in early.headers
    assert early.json()["session_expires_at"] == initial_exp

    # 2 days later (still well within 30-day TTL): /api/auth/status rolls forward and exposes header
    now += 2 * 24 * 60 * 60
    refreshed_status = client.get(
        "/api/auth/status",
        headers={"Authorization": f"Bearer {token}", "Origin": origin},
    )
    assert refreshed_status.status_code == 200
    new_token = refreshed_status.headers.get(main_module.REFRESHED_AUTH_HEADER)
    assert new_token and new_token != token
    assert refreshed_status.json()["session_expires_at"] > initial_exp
    assert main_module.REFRESHED_AUTH_HEADER in refreshed_status.headers.get("access-control-expose-headers", "")

    # Protected API calls also silently roll forward aged tokens
    refreshed_api = client.get(
        "/api/accounts",
        headers={"Authorization": f"Bearer {token}", "Origin": origin},
    )
    assert refreshed_api.status_code == 200
    assert refreshed_api.headers.get(main_module.REFRESHED_AUTH_HEADER)

    # New rolled token works cleanly and does not immediately rotate again
    with_new = client.get(
        "/api/auth/status",
        headers={"Authorization": f"Bearer {new_token}", "Origin": origin},
    )
    assert with_new.status_code == 200
    assert with_new.json()["authenticated"] is True
    assert main_module.REFRESHED_AUTH_HEADER not in with_new.headers

    # Past 30-day expiry: fail closed, never refresh
    now += main_module.AUTH_TOKEN_TTL_SECONDS + 60
    expired_api = client.get("/api/accounts", headers={"Authorization": f"Bearer {new_token}"})
    assert expired_api.status_code == 401
    assert main_module.REFRESHED_AUTH_HEADER not in expired_api.headers
    expired_status = client.get("/api/auth/status", headers={"Authorization": f"Bearer {new_token}"})
    assert expired_status.json()["authenticated"] is False
    assert main_module.REFRESHED_AUTH_HEADER not in expired_status.headers
