"""An unexpected database error is logged without the values that were sent."""

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from api.db import Database


def test_database_errors_do_not_show_values(database_url: str) -> None:
    session = Database(database_url).sessionmaker()
    with session, pytest.raises(DBAPIError) as err:
        session.execute(
            text("SELECT 1 / 0 WHERE :email <> ''").bindparams(email="ada@example.test")
        )
    assert "ada@example.test" not in str(err.value)
