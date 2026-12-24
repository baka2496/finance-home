"""Card payments recorded from the bank's own mail. All names and amounts are made up."""
import base64
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app import email_sync
from app.database import (
    Account, BalanceSnapshot, Base, CreditCardPayment, EmailCardRule, EmailImportRecord, Transaction,
)
from app.email_sync import parse_card_payment_notice, sync_gmail, taipei_today
from app.main import create_account_transfer, create_loan_payment
from app.schemas import AccountTransferCreate, LoanPaymentCreate
from app.services import create_balance_snapshot, get_latest_balance, import_csv, seed_defaults, transaction_fingerprint

RECEIPT = "CUBE App繳費通知信(信用卡費)"
SUMMARY = "國泰世華銀行信用卡繳款入帳彙整通知"
TODAY = taipei_today()


def receipt_text(day: date, amount: str, outcome: str = "繳費成功") -> str:
    return (
        f"<p>親愛的客戶 您好：</p><p>您於</p><p>{day:%Y/%m/%d} 10:20:30</p><p>使用CUBE App(原網銀App)繳納</p>"
        f"<p>本人國泰世華信用卡費 資訊如下：</p><p>繳費結果</p><p>{outcome}</p><p>繳費日期</p><p>{day:%Y/%m/%d}</p>"
        f"<p>扣款帳號</p><p>000-0000000****00000</p><p>銷帳帳號</p><p>0000000000000000</p><p>繳費金額</p><p>{amount}元</p>"
    )


def summary_text(*rows: tuple[date, str]) -> str:
    return "<p>您最新的繳款紀錄如下:</p>" + "".join(
        f"<p>繳款日</p><p>{day.year - 1911}/{day:%m/%d}</p><p>繳款方式</p><p>ＣＵＢＥＡｐｐ轉帳繳款</p>"
        f"<p>幣別</p><p>新臺幣</p><p>金額</p><p>{amount}</p>"
        for day, amount in rows
    ) + "<p>預借現金手續費：預借現金金額乘以3％加上新臺幣150元</p>"


class Mailbox:
    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self.mails: dict[str, tuple[str, datetime, str]] = {}
        monkeypatch.setattr(email_sync, "_gmail_access_token", lambda db: "fake")
        monkeypatch.setattr(email_sync, "_gmail_get", self.get)

    def add(self, mail_id: str, subject: str, when: datetime, html: str) -> None:
        self.mails[mail_id] = (subject, when, html)

    def get(self, token: str, path: str, params=None):
        if path == "/messages":  # Gmail lists the newest first
            newest = sorted(self.mails, key=lambda key: self.mails[key][1], reverse=True)
            return {"messages": [{"id": key} for key in newest]}
        subject, when, html = self.mails[path.rsplit("/", 1)[1]]
        return {"payload": {
            "mimeType": "text/html",
            "headers": [
                {"name": "From", "value": "service@pxbillrc01.cathaybk.com.tw"},
                {"name": "Subject", "value": subject},
                {"name": "Date", "value": when.strftime("%a, %d %b %Y %H:%M:%S +0800")},
            ],
            "body": {"data": base64.urlsafe_b64encode(html.encode()).decode()},
        }}


@pytest.fixture
def mailbox(monkeypatch):
    return Mailbox(monkeypatch)


@pytest.fixture
def db():
    engine = create_engine("sqlite+pysqlite:///:memory:")
    Base.metadata.create_all(engine)
    with Session(engine) as session:
        seed_defaults(session)
        bank = Account(name="測試銀行", account_type="bank", nature="asset", currency="TWD", owner="me")
        card = Account(name="測試卡", account_type="credit_card", nature="liability", currency="TWD", owner="me")
        session.add_all([bank, card])
        session.flush()
        session.add(EmailCardRule(
            name="測試卡", card_account_id=card.id, payment_account_id=bank.id,
            sender_pattern="cathaybk.com.tw", lookback_days=90,
        ))
        create_balance_snapshot(session, bank, Decimal(20000), TODAY - timedelta(days=40))
        for days, amount in ((60, 5000), (20, 3000)):
            buy(session, card, TODAY - timedelta(days=days), amount)
        session.commit()
        session.bank, session.card = bank, card
        yield session


def buy(db: Session, card: Account, day: date, amount: int) -> None:
    db.add(Transaction(
        account_id=card.id, transaction_date=day, description="測試消費", amount=-amount, currency="TWD",
        fx_rate=1, base_amount=-amount, transaction_kind="expense", source="gmail",
        fingerprint=transaction_fingerprint(card.id, day, Decimal(-amount), "測試消費"),
    ))
    db.flush()


def at(day: date, hour: int = 13) -> datetime:
    return datetime(day.year, day.month, day.day, hour, 2)


def paid(db: Session) -> list[tuple[date, int]]:
    rows = db.scalars(select(CreditCardPayment).order_by(CreditCardPayment.payment_date, CreditCardPayment.id)).all()
    return [(row.payment_date, int(row.amount)) for row in rows]


def balance(db: Session, account: Account) -> int:
    return int(get_latest_balance(db, account.id).amount)


def pay_by_hand(db: Session, day: date, amount: int):
    return create_loan_payment(LoanPaymentCreate(
        payment_account_id=db.bank.id, loan_account_id=db.card.id, principal=amount, interest=0, payment_date=day,
    ), db)


def test_reads_both_cathay_mails() -> None:
    day = date(2026, 3, 10)
    text = email_sync._plain_html(receipt_text(day, "7,654"))
    [receipt] = parse_card_payment_notice(RECEIPT, text, at(day))
    assert (receipt["date"], receipt["amount"], receipt["is_day_total"]) == (day, Decimal(7654), False)
    assert receipt["paid_at"] == at(day)
    text = email_sync._plain_html(summary_text((day, "1,000"), (day, "215"), (date(2026, 3, 11), "40")))
    notices = parse_card_payment_notice(SUMMARY, text, at(day))
    assert [(n["date"], n["amount"]) for n in notices] == [(day, Decimal(1215)), (date(2026, 3, 11), Decimal(40))]
    assert all(n["is_day_total"] for n in notices)


def test_ignores_failed_payments_and_other_mail() -> None:
    text = email_sync._plain_html(receipt_text(TODAY, "7,654", "繳費失敗"))
    assert parse_card_payment_notice(RECEIPT, text, at(TODAY)) == []
    text = email_sync._plain_html(receipt_text(TODAY, "7,654"))
    assert parse_card_payment_notice("CUBE App繳費通知信(電費)", text, at(TODAY)) == []
    assert parse_card_payment_notice("國泰世華銀行消費彙整通知", text, at(TODAY)) == []


def test_a_changed_mail_is_reported_not_guessed(db, mailbox) -> None:
    mailbox.add("m1", RECEIPT, at(TODAY), "<p>新版面 金額 7,654</p>")
    assert "看不懂" in sync_gmail(db)["errors"][0]
    assert paid(db) == []


def test_payment_lowers_the_debt_and_the_bank_balance_once(db, mailbox) -> None:
    day = TODAY - timedelta(days=5)
    mailbox.add("m1", RECEIPT, at(day), receipt_text(day, "6,500"))
    result = sync_gmail(db)
    assert (result["payments_created"], result["errors"]) == (1, [])
    assert paid(db) == [(day, 6500)]
    assert (balance(db, db.card), balance(db, db.bank)) == (1500, 13500)
    # The bank's summary a day later is the same money, and so is every later sync.
    mailbox.add("m2", SUMMARY, at(day + timedelta(days=1)), summary_text((day, "6,500")))
    for _ in range(3):
        assert sync_gmail(db)["payments_created"] == 0
    assert paid(db) == [(day, 6500)]
    assert (balance(db, db.card), balance(db, db.bank)) == (1500, 13500)
    assert {row.status for row in db.scalars(select(EmailImportRecord))} == {"processed"}


def test_receipt_and_summary_in_one_sync_count_once(db, mailbox) -> None:
    day = TODAY - timedelta(days=5)
    mailbox.add("m1", RECEIPT, at(day), receipt_text(day, "2,000"))
    mailbox.add("m2", RECEIPT, at(day, 15), receipt_text(day, "2,000"))
    mailbox.add("m3", SUMMARY, at(day + timedelta(days=1)), summary_text((day, "4,000")))
    sync_gmail(db)
    sync_gmail(db)
    assert sum(amount for _, amount in paid(db)) == 4000
    assert (balance(db, db.card), balance(db, db.bank)) == (4000, 16000)


def test_two_equal_payments_on_one_day_are_both_kept(db, mailbox) -> None:
    day = TODAY - timedelta(days=5)
    mailbox.add("m1", RECEIPT, at(day), receipt_text(day, "2,000"))
    mailbox.add("m2", RECEIPT, at(day, 15), receipt_text(day, "2,000"))
    sync_gmail(db)
    assert paid(db) == [(day, 2000), (day, 2000)]
    # The summary also lists NT$500 paid at a shop, which has no receipt mail.
    mailbox.add("m3", SUMMARY, at(day + timedelta(days=1)), summary_text((day, "4,000"), (day, "500")))
    sync_gmail(db)
    assert paid(db) == [(day, 2000), (day, 2000), (day, 500)]
    assert (balance(db, db.card), balance(db, db.bank)) == (3500, 15500)


def test_same_payment_typed_in_first_is_not_repeated(db, mailbox) -> None:
    day = TODAY - timedelta(days=5)
    pay_by_hand(db, day + timedelta(days=1), 6500)
    mailbox.add("m1", RECEIPT, at(day), receipt_text(day, "6,500"))
    assert sync_gmail(db)["payments_created"] == 0
    assert paid(db) == [(day + timedelta(days=1), 6500)]
    assert balance(db, db.bank) == 13500


def test_history_typed_in_with_other_amounts_is_left_alone(db, mailbox) -> None:
    old, new = TODAY - timedelta(days=15), TODAY - timedelta(days=2)
    pay_by_hand(db, TODAY - timedelta(days=10), 7000)
    mailbox.add("m1", RECEIPT, at(old), receipt_text(old, "4,321"))
    mailbox.add("m2", RECEIPT, at(new), receipt_text(new, "600"))
    sync_gmail(db)
    assert paid(db) == [(TODAY - timedelta(days=10), 7000), (new, 600)]
    assert balance(db, db.card) == 400


def test_payment_for_spending_before_the_first_known_purchase_is_left_alone(db, mailbox) -> None:
    day = TODAY - timedelta(days=60)
    mailbox.add("m1", RECEIPT, at(day), receipt_text(day, "4,000"))
    sync_gmail(db)
    assert paid(db) == []
    assert balance(db, db.card) == 8000


def test_typing_in_a_payment_the_mail_recorded_is_refused(db, mailbox) -> None:
    day = TODAY - timedelta(days=5)
    mailbox.add("m1", RECEIPT, at(day), receipt_text(day, "2,000"))
    sync_gmail(db)
    with pytest.raises(HTTPException) as error:
        pay_by_hand(db, day, 2000)
    assert error.value.status_code == 409
    with pytest.raises(HTTPException) as error:
        create_account_transfer(AccountTransferCreate(
            from_account_id=db.bank.id, to_account_id=db.card.id, amount=2000, transfer_date=day,
        ), db)
    assert error.value.status_code == 409
    assert balance(db, db.bank) == 18000


@pytest.mark.parametrize("minutes_after, left", [(30, 9999), (-30, 9999 - 2000)])
def test_balance_typed_in_after_paying_already_includes_it(db, mailbox, minutes_after, left) -> None:
    day = TODAY - timedelta(days=5)
    mailbox.add("m1", RECEIPT, at(day), receipt_text(day, "2,000"))
    typed = create_balance_snapshot(db, db.bank, Decimal(9999), day)
    taipei = timezone(timedelta(hours=8))
    typed.created_at = (at(day).replace(tzinfo=taipei).astimezone(timezone.utc).replace(tzinfo=None)
                        + timedelta(minutes=minutes_after))
    db.commit()
    sync_gmail(db)
    assert paid(db) == [(day, 2000)]
    assert balance(db, db.bank) == left


def test_debit_already_imported_from_the_bank_is_reused(db, mailbox) -> None:
    day = TODAY - timedelta(days=5)
    mapping = {"date": "日期", "description": "摘要", "amount": "金額"}
    csv = f"日期,摘要,金額\n{day:%Y-%m-%d},信用卡款,-2000\n".encode()
    import_csv(db, csv, db.bank, mapping)
    before = balance(db, db.bank)
    mailbox.add("m1", RECEIPT, at(day), receipt_text(day, "2,000"))
    sync_gmail(db)
    assert paid(db) == [(day, 2000)]
    assert balance(db, db.bank) == before
    assert len(db.scalars(select(Transaction).where(Transaction.account_id == db.bank.id)).all()) == 1


def test_bank_file_imported_later_does_not_repeat_the_payment(db, mailbox) -> None:
    day = TODAY - timedelta(days=5)
    mailbox.add("m1", RECEIPT, at(day), receipt_text(day, "2,000"))
    sync_gmail(db)
    csv = f"日期,摘要,金額\n{day:%Y-%m-%d},信用卡款,-2000\n".encode()
    result = import_csv(db, csv, db.bank, {"date": "日期", "description": "摘要", "amount": "金額"})
    assert (result["imported"], result["duplicates"]) == (0, 1)
    assert balance(db, db.bank) == 18000


def test_two_cards_of_one_bank_are_not_guessed(db, mailbox) -> None:
    other = Account(name="另一張卡", account_type="credit_card", nature="liability", currency="TWD", owner="me")
    db.add(other)
    db.flush()
    db.add(EmailCardRule(name="另一張卡", card_account_id=other.id, payment_account_id=db.bank.id,
                         sender_pattern="cathaybk.com.tw", lookback_days=90))
    db.commit()
    day = TODAY - timedelta(days=5)
    mailbox.add("m1", RECEIPT, at(day), receipt_text(day, "2,000"))
    assert sync_gmail(db)["errors"] == []
    assert paid(db) == []


def test_unusable_payment_account_is_reported(db, mailbox) -> None:
    db.bank.currency = "USD"
    db.commit()
    day = TODAY - timedelta(days=5)
    mailbox.add("m1", RECEIPT, at(day), receipt_text(day, "2,000"))
    result = sync_gmail(db)
    assert len(result["errors"]) == 1 and "付款帳戶" in result["errors"][0]
    assert paid(db) == []
    assert db.scalar(select(BalanceSnapshot.id).where(BalanceSnapshot.source == "gmail_autopay")) is None
