"""Alembic: upgrade from empty, downgrade one step, upgrade again; models match."""

from collections.abc import Iterator

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import Engine, create_engine, inspect, text
from testcontainers.community.postgres import PostgresContainer

from api.models import USER_TABLES, Base
from tests.conftest import migrate


@pytest.fixture
def empty_db(postgres: PostgresContainer, engine: Engine) -> Iterator[Engine]:
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
        conn.execute(text("DROP DATABASE IF EXISTS migrations_check"))
        conn.execute(text("CREATE DATABASE migrations_check"))
    url = engine.url.set(database="migrations_check")
    eng = create_engine(url)
    yield eng
    eng.dispose()
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
        conn.execute(text("DROP DATABASE migrations_check WITH (FORCE)"))


def tables(engine: Engine) -> set[str]:
    return set(inspect(engine).get_table_names()) - {"alembic_version"}


def test_upgrade_downgrade_upgrade(empty_db: Engine) -> None:
    assert tables(empty_db) == set()
    migrate(empty_db)
    expected = set(Base.metadata.tables)
    assert tables(empty_db) == expected
    # 0003 only widens a check constraint: one step down keeps every table.
    migrate(empty_db, "-1", down=True)
    assert tables(empty_db) == expected
    # Down to 0001 removes the final-test tables; base removes all.
    migrate(empty_db, "0001", down=True)
    assert tables(empty_db) == expected - {"final_attempts", "final_answers"}
    migrate(empty_db, "base", down=True)
    assert tables(empty_db) == set()
    migrate(empty_db)
    assert tables(empty_db) == expected


def test_models_match_migrations(engine: Engine) -> None:
    with engine.connect() as conn:
        diff = compare_metadata(MigrationContext.configure(conn), Base.metadata)
    assert diff == []


def test_every_user_table_is_indexed_on_user_id(engine: Engine) -> None:
    insp = inspect(engine)
    for model in USER_TABLES:
        name = model.__tablename__
        fks = insp.get_foreign_keys(name)
        assert any(fk["constrained_columns"] == ["user_id"] for fk in fks), name
        leading = [i["column_names"][0] for i in insp.get_indexes(name)]
        leading += [u["column_names"][0] for u in insp.get_unique_constraints(name)]
        assert "user_id" in leading, name
