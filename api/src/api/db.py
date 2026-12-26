"""Database engine (one per app, created on first use) and the per-request session."""

import threading
from collections.abc import Iterator

from fastapi import Request
from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker


class Database:
    def __init__(self, url: str) -> None:
        self._url = url
        self._lock = threading.Lock()
        self._sessionmaker: sessionmaker[Session] | None = None

    @property
    def sessionmaker(self) -> sessionmaker[Session]:
        with self._lock:
            if self._sessionmaker is None:
                if not self._url:
                    raise RuntimeError("API_DATABASE_URL is not set")
                # hide_parameters: a database error must not write learners' data to the log.
                engine: Engine = create_engine(
                    self._url,
                    pool_pre_ping=True,
                    pool_size=5,
                    max_overflow=5,
                    hide_parameters=True,
                )
                self._sessionmaker = sessionmaker(engine, expire_on_commit=False)
            return self._sessionmaker


def get_session(request: Request) -> Iterator[Session]:
    """One transaction per request: committed on success, rolled back on error."""
    database: Database = request.app.state.db
    with database.sessionmaker.begin() as session:
        yield session
