"""The exchange-rate update must not go to the cloud database once per rate.

It did: 400 days of 16 currencies were 6,400 trips. The daily update took over
5 minutes (seen 2026-12-23), and a backend restart in that time would break it off.

On 2026-12-24 the central bank's list still ended at 11-30, so US stocks were valued with a
rate 24 days old. The futures exchange publishes one every working day; it fills those days.
"""

from __future__ import annotations

import os
from datetime import date, datetime, timedelta
from decimal import Decimal
from types import SimpleNamespace

import httpx
import pytest
from sqlalchemy import create_engine, event, make_url, select, text
from sqlalchemy.orm import sessionmaker

from app import services
from app.database import FxRate

POSTGRES_URL = os.getenv("FINANCE_TEST_POSTGRES_URL", "")
CURRENCIES = 16
EXCHANGE_CURRENCIES = 7
LONG_AGO = datetime(2026, 1, 1)


def bank_row(day: date, **changed: str) -> list[str]:
    """One day as the central bank sends it (the published figures of 2026-11-30)."""
    row = [
        day.strftime("%Y%m%d"), "32.946", "159.62", "1.3074", "7.8322", "1328.3", "1.4267", "1.2901",
        "6.6527", "0.6629", "18390.0", "33.835", "4.1225", "63.806", "1.0916", "-", "-", "-", "25853.0",
    ]
    for column, value in changed.items():
        row[{"usd": 1, "jpy": 2, "eur": 14}[column]] = value
    return row


def exchange_row(day: date, **changed: str) -> dict[str, str]:
    """One day as the futures exchange sends it (the published figures of 2026-12-23)."""
    row = {
        "Date": day.strftime("%Y%m%d"), "USD/NTD": "33.096", "RMB/NTD": "4.932429", "EUR/USD": "1.0678",
        "USD/JPY": "161.75", "GBP/USD": "1.27595", "AUD/USD": "0.6488", "USD/HKD": "7.8375", "USD/RMB": "6.7099",
        "USD/ZAR": "17.8231", "NZD/USD": "0.53645",
    }
    return {**row, **{{"usd": "USD/NTD", "jpy": "USD/JPY"}[name]: value for name, value in changed.items()}}


@pytest.fixture(params=[
    "sqlite",
    pytest.param("postgres", marks=pytest.mark.skipif(
        not POSTGRES_URL, reason="needs FINANCE_TEST_POSTGRES_URL (set in CI)")),
])
def bank(request, monkeypatch):
    """An empty rate table, a central bank that sends ``bank.rows``, a futures exchange that sends
    ``bank.exchange`` (either is unreachable while None), and every statement sent."""
    if request.param == "sqlite":
        engine = create_engine("sqlite://")
    else:
        assert make_url(POSTGRES_URL).host in {"localhost", "127.0.0.1"}  # never the real one
        admin = create_engine(POSTGRES_URL)
        with admin.begin() as conn:
            conn.execute(text("DROP SCHEMA IF EXISTS fx_test CASCADE"))
            conn.execute(text("CREATE SCHEMA fx_test"))
        engine = create_engine(POSTGRES_URL, connect_args={"options": "-c search_path=fx_test"})
    FxRate.__table__.create(engine)
    bank = SimpleNamespace(rows=None, exchange=None, sent=[], db=sessionmaker(bind=engine, autoflush=False, expire_on_commit=False))

    @event.listens_for(engine, "before_cursor_execute")
    def note(_conn, _cursor, sql, parameters, _context, executemany):
        bank.sent.append((sql.split()[0], len(parameters) if executemany else 1))

    def get(url, **_kwargs):
        rows = {"cpx.cbc.gov.tw": bank.rows, "openapi.taifex.com.tw": bank.exchange}[httpx.URL(url).host]
        if rows is None:
            raise httpx.ConnectError("unreachable")
        body = {"data": {"dataSets": rows}} if rows is bank.rows else rows
        return httpx.Response(200, json=body, request=httpx.Request("GET", url))

    monkeypatch.setattr(services.httpx, "get", get)

    def refresh() -> dict:
        bank.sent.clear()
        with bank.db() as db:
            return services.refresh_fx_rates(db)

    bank.refresh = refresh
    yield bank
    engine.dispose()
    if request.param == "postgres":
        with admin.begin() as conn:
            conn.execute(text("DROP SCHEMA fx_test CASCADE"))
        admin.dispose()


def rates(bank, day: date) -> dict[str, FxRate]:
    with bank.db() as db:
        return {row.currency: row for row in db.scalars(select(FxRate).where(FxRate.rate_date == day))}


def test_the_daily_update_is_a_few_trips_and_writes_nothing_twice(bank):
    last = date(2026, 11, 30)
    bank.rows = [bank_row(last - timedelta(days=back)) for back in range(399, -1, -1)]
    bank.exchange = [exchange_row(last + timedelta(days=ahead)) for ahead in range(-20, 24)]
    result = {"saved": 400 * CURRENCIES + 23 * EXCHANGE_CURRENCIES, "latest_date": "2026-12-23", "errors": []}
    assert bank.refresh() == result
    assert [kind for kind, _ in bank.sent].count("SELECT") == 1

    # The next time both send the same days again.
    assert bank.refresh() == result
    assert [kind for kind, _ in bank.sent] == ["SELECT"]


def test_the_rates_are_the_published_ones(bank):
    day = date(2026, 11, 30)
    bank.rows = [bank_row(day)]
    bank.refresh()
    stored = rates(bank, day)
    assert len(stored) == CURRENCIES
    assert {name: str(stored[name].rate_to_twd) for name in ("TWD", "USD", "JPY", "EUR", "GBP", "IDR")} == {
        "TWD": "1.00000000",
        "USD": "32.94600000",
        "JPY": "0.20640271",  # 32.946 / 159.62
        "EUR": "35.96385360",  # 32.946 * 1.0916
        "GBP": "43.07360040",  # 32.946 * 1.3074
        "IDR": "0.00179152",  # 32.946 / 18390
    }
    assert {row.source for row in stored.values()} == {"CBC"}


def test_only_new_days_and_corrected_rates_are_written(bank):
    first, second = date(2026, 11, 27), date(2026, 11, 30)
    bank.rows = [bank_row(first)]
    bank.refresh()
    with bank.db() as db:
        for row in db.scalars(select(FxRate)):
            row.updated_at = LONG_AGO
        db.commit()

    bank.rows = [bank_row(first, jpy="160"), bank_row(second)]
    assert bank.refresh()["saved"] == 2 * CURRENCIES
    assert sum(rows for kind, rows in bank.sent if kind == "UPDATE") == 1
    earlier = rates(bank, first)
    assert earlier["JPY"].rate_to_twd == Decimal("0.20591250")
    assert {name for name, row in earlier.items() if row.updated_at != LONG_AGO} == {"JPY"}
    assert len(rates(bank, second)) == CURRENCIES


def test_a_rate_typed_by_hand_stays(bank):
    day = date(2026, 11, 30)
    with bank.db() as db:
        db.add(FxRate(currency="USD", rate_date=day, rate_to_twd=Decimal("31"), source="manual", manual=True))
        db.commit()
    bank.rows = [bank_row(day)]
    assert bank.refresh()["saved"] == CURRENCIES - 1
    stored = rates(bank, day)
    assert (stored["USD"].rate_to_twd, stored["USD"].source, stored["USD"].manual) == (Decimal("31"), "manual", True)
    assert stored["EUR"].rate_to_twd == Decimal("35.96385360")


def test_unreadable_days_are_left_out_and_a_repeated_day_counts_once(bank):
    day = date(2026, 11, 30)
    bank.rows = [
        ["not a date"], bank_row(day - timedelta(days=1), jpy="-"), bank_row(day - timedelta(days=2), jpy="0"),
        bank_row(day, usd="30"), bank_row(day),
    ]
    bank.refresh()
    assert rates(bank, day)["USD"].rate_to_twd == Decimal("32.946")
    with bank.db() as db:
        assert set(db.scalars(select(FxRate.rate_date))) == {day}


def test_days_the_bank_has_not_published_come_from_the_futures_exchange(bank):
    published, newer = date(2026, 11, 30), date(2026, 12, 23)
    bank.rows = [bank_row(published)]
    bank.exchange = [exchange_row(published), exchange_row(newer)]
    assert bank.refresh() == {"saved": CURRENCIES + EXCHANGE_CURRENCIES, "latest_date": "2026-12-23", "errors": []}
    assert {row.source for row in rates(bank, published).values()} == {"CBC"}
    assert rates(bank, published)["EUR"].rate_to_twd == Decimal("35.96385360")
    stored = rates(bank, newer)
    assert {row.source for row in stored.values()} == {"TAIFEX"}
    assert {name: str(row.rate_to_twd) for name, row in stored.items()} == {
        "USD": "33.09600000",
        "JPY": "0.20461206",  # 33.096 / 161.75
        "EUR": "35.33990880",  # 33.096 * 1.0678
        "GBP": "42.22884120",  # 33.096 * 1.27595
        "AUD": "21.47268480",  # 33.096 * 0.6488
        "HKD": "4.22277512",  # 33.096 / 7.8375
        "CNY": "4.93241330",  # 33.096 / 6.7099
    }
    with bank.db() as db:
        assert services.latest_fx_rate(db, "USD") == (Decimal("33.096"), False)
        assert services.latest_fx_rate(db, "USD", date(2026, 12, 22)) == (Decimal("32.946"), False)


def test_the_bank_replaces_those_days_once_it_publishes_them(bank):
    day = date(2026, 12, 23)
    bank.exchange = [exchange_row(day)]
    bank.rows = [bank_row(date(2026, 11, 30))]
    bank.refresh()
    bank.rows = [bank_row(date(2026, 11, 30)), bank_row(day, usd="33.1")]
    for _ in range(2):  # the exchange still sends that day, and must not take it back
        bank.refresh()
        assert {(row.source, row.currency) for row in rates(bank, day).values()} >= {("CBC", "USD"), ("CBC", "KRW")}
        assert rates(bank, day)["USD"].rate_to_twd == Decimal("33.1")
    assert {kind for kind, _ in bank.sent} == {"SELECT"}  # nothing written the second time

    # Not even when the bank cannot be reached.
    bank.rows = None
    assert bank.refresh()["errors"] == ["央行匯率暫時無法取得（ConnectError）"]
    assert rates(bank, day)["USD"].rate_to_twd == Decimal("33.1")


def test_a_rate_typed_by_hand_stays_on_the_exchange_days_too(bank):
    day = date(2026, 12, 23)
    with bank.db() as db:
        db.add(FxRate(currency="USD", rate_date=day, rate_to_twd=Decimal("31"), source="manual", manual=True))
        db.commit()
    bank.exchange = [exchange_row(day)]
    assert bank.refresh()["saved"] == EXCHANGE_CURRENCIES - 1
    assert (rates(bank, day)["USD"].rate_to_twd, rates(bank, day)["USD"].source) == (Decimal("31"), "manual")


@pytest.mark.parametrize(("down", "name", "day"), [
    ("rows", "央行", date(2026, 12, 23)), ("exchange", "期交所", date(2026, 11, 30))])
def test_one_source_down_is_reported_and_the_other_still_counts(bank, down, name, day):
    bank.rows, bank.exchange = [bank_row(date(2026, 11, 30))], [exchange_row(date(2026, 12, 23))]
    setattr(bank, down, None)
    result = bank.refresh()
    assert (result["latest_date"], result["errors"]) == (day.isoformat(), [f"{name}匯率暫時無法取得（ConnectError）"])
    assert rates(bank, day)["USD"].rate_to_twd > 30


def test_unreadable_exchange_days_are_left_out(bank):
    day = date(2026, 12, 23)
    bank.exchange = [
        exchange_row(day), exchange_row(day - timedelta(days=1), usd="0"), exchange_row(day - timedelta(days=2), jpy="-"),
        exchange_row(day - timedelta(days=3), jpy="0"), exchange_row(day - timedelta(days=4), usd="NaN"),
        {"Date": "20261218"}, "not a day",
    ]
    bank.refresh()
    with bank.db() as db:
        assert set(db.scalars(select(FxRate.rate_date))) == {day}


@pytest.mark.parametrize("rows", [None, [], [["not a date"]]])
def test_without_any_readable_rate_it_fails_and_changes_nothing(bank, rows):
    day = date(2026, 11, 30)
    bank.rows = [bank_row(day)]
    bank.refresh()
    bank.rows = bank.exchange = rows
    with pytest.raises(ValueError, match="央行匯率暫時無法取得.*期交所匯率暫時無法取得"):
        bank.refresh()
    assert bank.sent == []
    assert rates(bank, day)["USD"].rate_to_twd == Decimal("32.946")
