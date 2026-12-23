"""Supabase's public web API must not reach any table of the app.

CI runs the tests marked ``on_postgres`` against a throwaway Postgres. To run them
elsewhere, set FINANCE_TEST_POSTGRES_URL to an empty Postgres on this computer.
"""

from __future__ import annotations

import os
from contextlib import contextmanager
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, make_url, text
from sqlalchemy.exc import OperationalError, ProgrammingError
from sqlalchemy.orm import sessionmaker

from app import main as main_module
from app.database import Base, get_db

POSTGRES_URL = os.getenv("FINANCE_TEST_POSTGRES_URL", "")
on_postgres = pytest.mark.skipif(not POSTGRES_URL, reason="needs FINANCE_TEST_POSTGRES_URL (set in CI)")


class FakeCloud:
    """Answers "which tables are still open?" and notes what is sent, one list per transaction."""

    dialect = SimpleNamespace(name="postgresql")

    def __init__(self, still_open: list[str], busy: str = ""):
        self.still_open, self.busy = still_open, busy
        self.transactions: list[list[str]] = []

    @contextmanager
    def connect(self):
        yield SimpleNamespace(scalars=lambda _: SimpleNamespace(all=lambda: self.still_open))

    @contextmanager
    def begin(self):
        sent: list[str] = []
        self.transactions.append(sent)

        def execute(statement):
            if self.busy and f"TABLE {self.busy} " in str(statement):
                raise OperationalError(str(statement), {}, Exception("lock timeout"))
            sent.append(str(statement))

        yield SimpleNamespace(execute=execute)


def test_each_open_table_is_shut_in_its_own_short_transaction(monkeypatch):
    cloud = FakeCloud(["budgets", "transactions"])
    monkeypatch.setattr(main_module, "engine", cloud)
    main_module.enable_row_level_security()
    wait = f"SET LOCAL lock_timeout = '{main_module.RLS_LOCK_WAIT}'"
    assert cloud.transactions == [
        [wait, "ALTER TABLE budgets ENABLE ROW LEVEL SECURITY"],
        [wait, "ALTER TABLE transactions ENABLE ROW LEVEL SECURITY"],
    ]


def test_nothing_is_locked_when_every_table_is_already_shut(monkeypatch):
    cloud = FakeCloud([])
    monkeypatch.setattr(main_module, "engine", cloud)
    main_module.enable_row_level_security()
    assert cloud.transactions == []


def test_a_busy_table_does_not_stop_the_start_or_the_other_tables(monkeypatch, caplog):
    cloud = FakeCloud(["accounts", "budgets"], busy="accounts")
    monkeypatch.setattr(main_module, "engine", cloud)
    main_module.enable_row_level_security()
    assert cloud.transactions[1][1] == "ALTER TABLE budgets ENABLE ROW LEVEL SECURITY"
    assert "accounts" in caplog.text


def test_the_local_database_gets_no_postgres_statements(monkeypatch):
    local = create_engine("sqlite://")
    sent: list[str] = []
    event.listen(local, "before_cursor_execute", lambda _c, _cur, sql, *_: sent.append(sql))
    monkeypatch.setattr(main_module, "engine", local)
    main_module.enable_row_level_security()
    assert sent == []
    local.dispose()


def test_every_start_checks_after_new_tables_are_created(monkeypatch):
    steps: list[str] = []
    create_all = Base.metadata.create_all
    monkeypatch.setattr(Base.metadata, "create_all", lambda **kwargs: (create_all(**kwargs), steps.append("create")))
    monkeypatch.setattr(main_module, "enable_row_level_security", lambda: steps.append("shut"))
    with TestClient(main_module.app):
        pass
    assert steps == ["create", "shut"]


@pytest.fixture()
def supabase(monkeypatch):
    """An empty Postgres set up like Supabase: public roles get every right on new tables."""
    # This fixture empties the database, so it must never be pointed at the real one.
    assert make_url(POSTGRES_URL).host in {"localhost", "127.0.0.1"}
    admin = create_engine(POSTGRES_URL)
    with admin.begin() as conn:
        conn.execute(text("DROP SCHEMA public CASCADE"))
        conn.execute(text("CREATE SCHEMA public"))
        for role in ("anon", "authenticated", "finance_app"):
            if not conn.scalar(text("SELECT 1 FROM pg_roles WHERE rolname = :role"), {"role": role}):
                conn.execute(text(f"CREATE ROLE {role} NOLOGIN"))
        conn.execute(text("GRANT ALL ON SCHEMA public TO finance_app"))
        conn.execute(text("GRANT USAGE ON SCHEMA public TO anon, authenticated"))
        for kind in ("TABLES", "SEQUENCES"):
            conn.execute(text(
                f"ALTER DEFAULT PRIVILEGES FOR ROLE finance_app IN SCHEMA public GRANT ALL ON {kind} TO anon, authenticated"
            ))
        conn.execute(text("CREATE TABLE of_someone_else (id INTEGER)"))
    # The app's role owns its tables and has no other special right.
    app_engine = create_engine(POSTGRES_URL, connect_args={"options": "-c role=finance_app"})
    monkeypatch.setattr(main_module, "engine", app_engine)
    make_session = sessionmaker(bind=app_engine, autoflush=False, expire_on_commit=False)

    def session():
        with make_session() as db:
            yield db

    main_module.app.dependency_overrides[get_db] = session

    def open_tables() -> set[str]:
        with admin.connect() as conn:
            return set(conn.scalars(text(
                "SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace "
                "AND relkind = 'r' AND NOT relrowsecurity"
            )))

    @contextmanager
    def public_role(name: str):
        with admin.connect() as conn:
            conn.execute(text(f"SET ROLE {name}"))
            yield conn
            conn.rollback()
            conn.execute(text("RESET ROLE"))

    yield SimpleNamespace(admin=admin, app=app_engine, open_tables=open_tables, public_role=public_role)
    main_module.app.dependency_overrides.pop(get_db, None)
    app_engine.dispose()
    admin.dispose()


@on_postgres
def test_a_start_shuts_out_the_public_roles_and_the_app_keeps_working(supabase):
    # Tables made by earlier versions, two of them no longer in the models.
    Base.metadata.create_all(supabase.app)
    with supabase.app.begin() as conn:
        for table in ("budgets", "goals"):
            conn.execute(text(f"CREATE TABLE {table} (id SERIAL PRIMARY KEY, name TEXT)"))
            conn.execute(text(f"INSERT INTO {table} (name) VALUES ('private')"))
    with supabase.public_role("anon") as anon:
        assert anon.scalar(text("SELECT count(*) FROM budgets")) == 1  # what must be shut

    for _ in range(2):  # a second start finds nothing left to do
        with TestClient(main_module.app) as client:
            assert supabase.open_tables() == {"of_someone_else"}
            categories = client.get("/api/categories").json()
            assert categories
            added = client.post("/api/accounts", json={
                "name": "銀行", "account_type": "bank", "nature": "asset", "currency": "TWD",
                "is_liquid": True, "opening_balance": 1000, "opening_date": "2026-12-23",
            })
            assert added.status_code == 201, added.text
            assert added.json()["id"] in {row["id"] for row in client.get("/api/accounts").json()}

    for role in ("anon", "authenticated"):
        with supabase.public_role(role) as stranger:
            for table in ("accounts", "categories", "budgets", "goals"):
                assert stranger.scalar(text(f"SELECT count(*) FROM {table}")) == 0
            assert stranger.execute(text("UPDATE budgets SET name = 'x'")).rowcount == 0
            assert stranger.execute(text("DELETE FROM budgets")).rowcount == 0
            with pytest.raises(ProgrammingError, match="row-level security"):
                stranger.execute(text("INSERT INTO budgets (name) VALUES ('x')"))


@on_postgres
def test_a_table_in_use_is_left_for_the_next_start(supabase, monkeypatch, caplog):
    monkeypatch.setattr(main_module, "RLS_LOCK_WAIT", "200ms")
    Base.metadata.create_all(supabase.app)
    with supabase.admin.connect() as other_backend:
        other_backend.execute(text("SELECT count(*) FROM categories"))  # still in its transaction
        main_module.enable_row_level_security()
        assert supabase.open_tables() == {"categories", "of_someone_else"}
        assert "categories" in caplog.text
    main_module.enable_row_level_security()
    assert supabase.open_tables() == {"of_someone_else"}
