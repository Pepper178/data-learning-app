"""The server clock, as a dependency so tests can move it."""

from datetime import UTC, datetime


def get_now() -> datetime:
    return datetime.now(UTC)
