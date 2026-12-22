"""Transactions recorded on the phone without a network and uploaded later (2026-12-22).

An upload may be repeated (the answer got lost on the way), and it may arrive after newer
entries. Neither may put the books out of balance.
"""

from __future__ import annotations

from datetime import date, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect

from app import main as main_module
from app.database import Base
from test_api import client  # noqa: F401  (shared fixture: a fresh in-memory database)

TODAY = date.today()


def make_account(client: TestClient, balance: int = 1000, days_ago: int = 5, nature: str = "asset", kind: str | None = None) -> int:
    response = client.post("/api/accounts", json={
        "name": "離線測試", "account_type": kind or ("cash" if nature == "asset" else "credit_card"), "nature": nature, "currency": "TWD",
        "opening_balance": balance, "opening_date": str(TODAY - timedelta(days=days_ago)),
    })
    assert response.status_code == 201, response.text
    return response.json()["id"]


def record(client: TestClient, account: int, amount: int, days_ago: int = 0, description: str = "午餐", **extra):
    return client.post("/api/transactions", json={
        "account_id": account, "transaction_date": str(TODAY - timedelta(days=days_ago)),
        "description": description, "amount": amount, "transaction_kind": "expense", **extra,
    })


def balance(client: TestClient, account: int) -> float:
    return next(row["balance"] for row in client.get("/api/accounts").json() if row["id"] == account)


def count(client: TestClient) -> int:
    return len(client.get("/api/transactions").json())


def test_uploading_the_same_entry_twice_records_it_once(client):
    account = make_account(client)
    first = record(client, account, -100, client_id="phone-entry-0001")
    again = record(client, account, -100, client_id="phone-entry-0001")
    assert first.status_code == again.status_code == 201
    assert again.json() == {"id": first.json()["id"], "duplicate": True}
    assert count(client) == 1
    assert balance(client, account) == 900


def test_a_real_second_purchase_can_be_kept(client):
    account = make_account(client)
    assert record(client, account, -30, client_id="bus-morning").status_code == 201
    assert record(client, account, -30, client_id="bus-evening").status_code == 409
    kept = record(client, account, -30, client_id="bus-evening", allow_duplicate=True)
    assert kept.status_code == 201
    assert record(client, account, -30, client_id="bus-evening", allow_duplicate=True).json()["duplicate"] is True
    assert count(client) == 2
    assert balance(client, account) == 940


def test_keeping_a_duplicate_needs_its_own_id(client):
    account = make_account(client)
    assert record(client, account, -30, allow_duplicate=True).status_code == 422


def test_an_older_entry_uploaded_after_a_newer_one_still_changes_the_balance(client):
    account = make_account(client)
    assert record(client, account, -100, days_ago=0, description="今天").status_code == 201
    assert record(client, account, -50, days_ago=1, description="昨天離線").status_code == 201
    assert balance(client, account) == 850
    assert record(client, account, -10, days_ago=0, description="再一筆").status_code == 201
    assert balance(client, account) == 840


def test_an_older_card_purchase_uploaded_late_raises_the_debt(client):
    card = make_account(client, nature="liability")
    before = abs(balance(client, card))
    record(client, card, -100, days_ago=0, description="今天")
    record(client, card, -50, days_ago=1, description="昨天離線")
    assert abs(balance(client, card)) == before + 150


def test_a_balance_confirmed_later_already_includes_the_older_entry(client):
    account = make_account(client)
    confirmed = client.post(f"/api/accounts/{account}/balance", json={"amount": 700, "snapshot_date": str(TODAY)})
    assert confirmed.status_code == 201, confirmed.text
    record(client, account, -50, days_ago=1, description="昨天離線")
    assert balance(client, account) == 700
    record(client, account, -20, days_ago=0, description="今天")
    record(client, account, -30, days_ago=1, description="昨天離線二")
    assert balance(client, account) == 680


def test_a_loan_or_transfer_after_the_entry_does_not_hide_it(client):
    account, other = make_account(client), make_account(client)
    moved = client.post("/api/account-transfers", json={
        "from_account_id": account, "to_account_id": other, "transfer_date": str(TODAY), "amount": 200,
    })
    assert moved.status_code in {200, 201}, moved.text
    record(client, account, -50, days_ago=1, description="昨天離線")
    assert balance(client, account) == 750


def test_older_transfers_loan_payments_and_trades_change_the_balance_too(client):
    yesterday = str(TODAY - timedelta(days=1))

    def post(path: str, **payload):
        response = client.post(path, json=payload)
        assert response.status_code == 201, response.text

    account, other = make_account(client), make_account(client)
    loan = make_account(client, balance=5000, nature="liability", kind="loan")
    record(client, account, -100, description="今天")
    record(client, other, -100, description="今天")
    record(client, loan, -100, description="今天的利息")

    post("/api/account-transfers", from_account_id=account, to_account_id=other, transfer_date=yesterday, amount=200)
    assert (balance(client, account), balance(client, other)) == (700, 1100)

    post("/api/loan-payments", payment_account_id=account, loan_account_id=loan, payment_date=yesterday, principal=300, interest=10)
    assert (balance(client, account), abs(balance(client, loan))) == (390, 4800)

    broker = make_account(client, balance=0, kind="brokerage")
    post("/api/investment-trades", account_id=broker, cash_account_id=account, trade_date=yesterday, side="buy", market="TW", symbol="0050",
         quantity=1, total_amount=90, manual_price=90)
    assert balance(client, account) == 300


def test_an_existing_database_gets_the_new_column(monkeypatch, tmp_path):
    engine = create_engine(f"sqlite:///{(tmp_path / 'old.db').as_posix()}")
    Base.metadata.create_all(engine)
    with engine.begin() as connection:
        connection.exec_driver_sql("DROP INDEX uq_transaction_client_id")
        connection.exec_driver_sql("ALTER TABLE transactions DROP COLUMN client_id")
    monkeypatch.setattr(main_module, "engine", engine)
    main_module.ensure_schema()
    main_module.ensure_schema()  # every start runs it again
    assert "client_id" in {column["name"] for column in inspect(engine).get_columns("transactions")}
    assert any(index["name"] == "uq_transaction_client_id" and index["unique"] for index in inspect(engine).get_indexes("transactions"))
    engine.dispose()
