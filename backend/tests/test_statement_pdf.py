"""Statement PDFs must give the same text, bill and purchases after a pypdf upgrade.

pypdf 7.2.0 changed how it breaks lines without saying so in its changelog, and
``parse_card_email`` reads purchases line by line. If the exact text below changes,
compare the old and new version on real layouts before raising the pin.
"""

import base64
import json
from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest

from app.email_sync import _pdf_text, parse_card_email

TESTS = Path(__file__).parent
PDFS = json.loads((TESTS / "fixtures" / "statement_pdfs.json").read_text(encoding="utf-8"))
RECEIVED = date(2026, 12, 6)
BILL = {
    "amount_due": Decimal("12345"),
    "due_date": date(2026, 12, 23),
    "statement_date": date(2026, 12, 5),
}
TABLE_TEXT = """範例銀行 信用卡電子帳單
帳單結帳日： 2026/12/05
繳款截止日： 2026/12/23
本期應繳總金額： NT$12,345
最低應繳金額： NT$1,000
帳單結帳日 繳款截止日 本期應繳總金額 最低應繳金額
2026/12/052026/12/23NT$12,345 NT$1,000
消費日 入帳日 交易說明 外幣金額 新臺幣金額
11/08 11/10 全聯福利中心－台北店 1,280
11/09 11/11 統一超商（股）公司 85
11/12 11/14 APPLE.COM/BILL 愛爾蘭 USD 9.99 321
11/15 11/17 高鐵購票 南港→左營 1,490
11/18 11/20 喆堃牛肉麵\u3000犇羴鱻店 360
11/20 11/22 退款：蝦皮購物 -499
11/25 11/27 國外交易服務費 1.5% 5
11/28 11/30 保險費分期 03/12 期 9,303"""
PURCHASES = [
    (date(2026, 11, 8), "全聯福利中心－台北店", Decimal("-1280")),
    (date(2026, 11, 9), "統一超商（股）公司", Decimal("-85")),
    (date(2026, 11, 12), "APPLE.COM/BILL 愛爾蘭 USD 9.99", Decimal("-321")),
    (date(2026, 11, 15), "高鐵購票 南港→左營", Decimal("-1490")),
    (date(2026, 11, 18), "喆堃牛肉麵 犇羴鱻店", Decimal("-360")),
    (date(2026, 11, 25), "國外交易服務費 1.5%", Decimal("-5")),
    (date(2026, 11, 28), "保險費分期 03/12 期", Decimal("-9303")),
]


def purchases(parsed):
    return [(row["date"], row["description"], row["amount"]) for row in parsed["transactions"]]


@pytest.mark.parametrize("protection", PDFS["table"])
def test_statement_table_is_read_row_by_row(protection):
    content = base64.b64decode(PDFS["table"][protection])
    text = _pdf_text(content, PDFS["password"])
    assert text == TABLE_TEXT
    parsed = parse_card_email(text, RECEIVED)
    assert parsed["bill"] == BILL
    assert purchases(parsed) == PURCHASES


@pytest.mark.parametrize("protection", [name for name in PDFS["table"] if name != "no password"])
@pytest.mark.parametrize("password", [None, "", "wrong"])
def test_protected_statement_needs_the_right_password(protection, password):
    with pytest.raises(ValueError, match="正確的開啟密碼"):
        _pdf_text(base64.b64decode(PDFS["table"][protection]), password)


def test_big5_statement_without_embedded_font_is_read():
    text = _pdf_text(base64.b64decode(PDFS["big5"]), None)
    assert "全聯福利中心－台北店 1,280" in text
    assert parse_card_email(text, RECEIVED)["bill"] == BILL


@pytest.mark.parametrize("content", [b"<html>not a pdf</html>", b"%PDF-1.4\n%%EOF"])
def test_broken_statement_is_reported_as_unreadable(content):
    with pytest.raises(ValueError, match="無法解析"):
        _pdf_text(content, None)


@pytest.mark.parametrize(
    "summary",
    [
        "2026/12/05 2026/12/23 NT$12,345 NT$1,000",
        "2026/12/05 2026/12/23 12,345 1,000",
        "2026/12/05 2026/12/23 新臺幣 12,345 新臺幣 1,000",
    ],
)
def test_summary_row_is_not_a_purchase(summary):
    text = f"{summary}\n11/08 11/10 全聯福利中心 1,280\n11/09 11/11 711 85\n11/10 11/12 7-11 60"
    assert purchases(parse_card_email(text, RECEIVED)) == [
        (date(2026, 11, 8), "全聯福利中心", Decimal("-1280")),
        (date(2026, 11, 9), "711", Decimal("-85")),
        (date(2026, 11, 10), "7-11", Decimal("-60")),
    ]


def test_every_package_is_pinned_to_one_version():
    # The home PC and Render install separately; a range lets them run different versions.
    lines = (TESTS.parent / "requirements.txt").read_text(encoding="utf-8").split()
    assert [line for line in lines if "==" not in line] == []
