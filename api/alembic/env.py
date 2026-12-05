"""Alembic environment. Uses the connection passed in by tests, else API_DATABASE_URL."""

from logging.config import fileConfig

from sqlalchemy import Connection, create_engine, pool

from alembic import context
from api.config import get_settings
from api.models import Base

config = context.config
if config.config_file_name is not None and config.attributes.get("configure_logger", True):
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def run(connection: Connection) -> None:
    context.configure(connection=connection, target_metadata=target_metadata, compare_type=True)
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    connection: Connection | None = config.attributes.get("connection")
    if connection is not None:
        run(connection)
        return
    url = get_settings().database_url.get_secret_value()
    if not url:
        raise RuntimeError("API_DATABASE_URL is not set")
    engine = create_engine(url, poolclass=pool.NullPool)
    with engine.connect() as conn:
        run(conn)


if context.is_offline_mode():
    raise RuntimeError("Offline (SQL script) migrations are not used")
run_migrations_online()
