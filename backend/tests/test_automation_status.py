from __future__ import annotations

import json
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import main as main_module
from app.database import Account, AppSetting, Base, FxRate, Position


@pytest.fixture()
def isolated_session(monkeypatch: pytest.MonkeyPatch):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine, expire_on_commit=False)
    monkeypatch.setattr(main_module, "SessionLocal", Session)
    return Session


def _run_with_exchange_result(monkeypatch: pytest.MonkeyPatch, exchange_result: dict[str, Any], *, fx: bool = False) -> None:
    account = object()
    monkeypatch.setattr(main_module, "binance_connection_statuses", lambda db: [{"connected": True, "account_id": 2}])
    real_get = main_module.Session.get
    monkeypatch.setattr(
        main_module.Session, "get",
        lambda self, model, key, *args, **kwargs: account if model is main_module.Account else real_get(self, model, key, *args, **kwargs),
    )
    monkeypatch.setattr(main_module, "sync_binance_account", lambda db, acc, force=False: exchange_result)
    monkeypatch.setattr(main_module, "_should_refresh_fx", lambda db, now: fx)
    monkeypatch.setattr(main_module, "refresh_market_prices", lambda db: {"updated": 0, "skipped": 0, "warnings": [], "errors": []})
    monkeypatch.setattr(main_module, "repair_linked_transfer_kinds", lambda db: {"updated": 0})
    monkeypatch.setattr(main_module, "repair_cross_source_card_duplicates", lambda db: {"removed": 0})
    monkeypatch.setattr(main_module, "gmail_status", lambda db: {"connected": False})
    monkeypatch.setattr(main_module, "record_valuation", lambda db: None)
    main_module.run_automatic_updates()


def _status(Session) -> tuple[str, dict[str, Any]]:
    with Session() as db:
        return db.get(AppSetting, "automation:last_status").value, json.loads(db.get(AppSetting, "automation:last_result").value)


def test_paused_exchange_is_not_reported_as_success(isolated_session, monkeypatch: pytest.MonkeyPatch):
    # 2026-11: Binance holdings were stale for four weeks while the page said "更新成功".
    _run_with_exchange_result(monkeypatch, {
        "updated": False, "skipped": True,
        "warnings": ["幣安限流暫停中，將於 2026/11/12 04:34 後自動重試"],
    })
    status, result = _status(isolated_session)
    assert status == "warning"
    assert result["exchanges_skipped"] == 1
    assert result["warnings"] == ["幣安限流暫停中，將於 2026/11/12 04:34 後自動重試"]


def test_updated_exchange_is_success(isolated_session, monkeypatch: pytest.MonkeyPatch):
    _run_with_exchange_result(monkeypatch, {"updated": True, "skipped": False, "warnings": []})
    status, result = _status(isolated_session)
    assert status == "success"
    assert result["exchanges_updated"] == 1


def _reminder(Session, monkeypatch: pytest.MonkeyPatch, *, token: str = "test-token", **settings: str) -> dict[str, Any] | None:
    monkeypatch.setenv("FINANCE_AUTOMATION_TOKEN", token)
    with Session() as db:
        for key, value in settings.items():
            db.merge(AppSetting(key=f"automation:{key}", value=value))
        db.commit()
        # Nobody's data is up to date, so the reminder is there for every owner.
        found = [
            next((item for item in main_module.actionable_reminders(db, owner) if item["id"] == "automation"), None)
            for owner in ("all", "me", "partner")
        ]
    assert found[0] == found[1] == found[2]
    return found[0]


def _hours_ago(hours: float) -> str:
    return (datetime.utcnow() - timedelta(hours=hours)).isoformat(timespec="seconds")


def test_overview_says_when_the_hourly_update_has_stopped(isolated_session, monkeypatch: pytest.MonkeyPatch):
    # 2026-12: a deploy dropped the hourly job. For 13 days only the Settings page showed it.
    reminder = _reminder(isolated_session, monkeypatch, last_run_at=_hours_ago(13 * 24 + 1), last_status="warning")
    assert reminder == {"id": "automation", "label": "自動更新已停 13 天", "action": "查看同步狀態", "href": "/settings#exchange", "tone": "warning"}
    assert _reminder(isolated_session, monkeypatch, last_run_at=_hours_ago(7.5))["label"] == "自動更新已停 7 小時"


def test_short_gaps_and_manual_mode_do_not_warn(isolated_session, monkeypatch: pytest.MonkeyPatch):
    assert _reminder(isolated_session, monkeypatch) is None
    assert _reminder(isolated_session, monkeypatch, last_run_at=_hours_ago(5.9)) is None
    assert _reminder(isolated_session, monkeypatch, last_run_at="invalid") is None
    # Without a token there is no hourly update that could have stopped.
    assert _reminder(isolated_session, monkeypatch, token="", last_run_at=_hours_ago(100)) is None


def test_runs_that_break_off_every_hour_still_count_as_stopped(isolated_session, monkeypatch: pytest.MonkeyPatch):
    _run_with_exchange_result(monkeypatch, {"updated": True, "skipped": False, "warnings": []})
    assert _reminder(isolated_session, monkeypatch) is None
    completed = _hours_ago(9)
    with isolated_session() as db:
        db.get(AppSetting, "automation:last_completed_at").value = completed
        db.commit()

    def broken(db):
        raise RuntimeError("資料庫忙碌")

    monkeypatch.setattr(main_module, "binance_connection_statuses", broken)
    main_module.run_automatic_updates()
    with isolated_session() as db:
        assert db.get(AppSetting, "automation:last_status").value == "failed"
        assert db.get(AppSetting, "automation:last_run_at").value > completed
    assert _reminder(isolated_session, monkeypatch)["label"] == "自動更新已停 9 小時"


def test_a_rate_source_that_is_down_is_not_reported_as_success(isolated_session, monkeypatch: pytest.MonkeyPatch):
    problem = "期交所匯率暫時無法取得（ConnectError）"
    monkeypatch.setattr(main_module, "refresh_fx_rates", lambda db: {
        "saved": 6400, "latest_date": "2026-11-30", "errors": [problem]})
    _run_with_exchange_result(monkeypatch, {"updated": True, "skipped": False, "warnings": []}, fx=True)
    status, result = _status(isolated_session)
    assert (status, result["errors"], result["fx_saved"]) == ("warning", [problem], 6400)


def test_rates_are_fetched_every_sixth_hourly_run(isolated_session):
    # A day's rate comes out early the next morning. The runs start a few seconds apart, and
    # on 2026-12-24 a full 24 hours was missed by two of them.
    start = datetime(2026, 12, 24, 14, 7, 16)
    with isolated_session() as db:
        assert main_module._should_refresh_fx(db, start)
        db.add(AppSetting(key="automation:last_fx_attempt_at", value=start.isoformat()))
        db.commit()
        due = [main_module._should_refresh_fx(db, start + timedelta(hours=hours, seconds=-5)) for hours in range(1, 8)]
    assert due == [False] * 5 + [True] * 2


def _fx_reminder(Session, owner: str = "all") -> dict[str, Any] | None:
    with Session() as db:
        return next((item for item in main_module.actionable_reminders(db, owner) if item["id"] == "fx"), None)


def test_overview_says_when_the_rate_of_a_holding_is_old(isolated_session):
    # On 2026-12-24 US stocks were valued with the rate of 11-30 and nothing said so.
    def rate(currency: str, days_ago: int) -> FxRate:
        return FxRate(currency=currency, rate_date=date.today() - timedelta(days=days_ago), rate_to_twd=Decimal("33"), source="CBC")

    with isolated_session() as db:
        account = Account(name="券商", account_type="brokerage", owner="me")
        db.add_all([account, rate("USD", 24), rate("USD", 40), rate("KRW", 90), rate("TWD", 90)])
        db.commit()
        assert _fx_reminder(isolated_session) is None  # no foreign holding, so nothing depends on it
        db.add(Position(account_id=account.id, market="US", symbol="VOO", name="VOO", quantity=1, average_cost=1, currency="USD"))
        db.commit()
        day = date.today() - timedelta(days=24)
        assert _fx_reminder(isolated_session) == {
            "id": "fx", "label": f"匯率停在 {day.month}/{day.day}，已 24 天沒更新", "action": "查看匯率",
            "href": "/settings#market", "tone": "warning"}
        assert _fx_reminder(isolated_session, "partner") is None
        db.add(rate("USD", 14))  # the market's longest holiday is not a problem
        db.commit()
    assert _fx_reminder(isolated_session) is None


def test_the_rate_list_has_the_newest_day_of_each_currency(isolated_session):
    with isolated_session() as db:
        for currency, day, value, source in (
            ("USD", 30, "32.946", "CBC"), ("USD", 23, "33.096", "TAIFEX"), ("KRW", 30, "0.0248", "CBC")):
            month = 11 if day == 30 else 12
            db.add(FxRate(currency=currency, rate_date=date(2026, month, day), rate_to_twd=Decimal(value), source=source))
        db.commit()
        assert main_module.list_fx(db) == [
            {"currency": "KRW", "rate_date": date(2026, 11, 30), "rate_to_twd": 0.0248, "source": "CBC", "manual": False},
            {"currency": "USD", "rate_date": date(2026, 12, 23), "rate_to_twd": 33.096, "source": "TAIFEX", "manual": False},
        ]
