"""Settings from the environment (prefix ``API_``). Secrets never have defaults."""

from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="API_", extra="ignore")

    env: Literal["prod", "dev", "test"] = "prod"
    #: SQLAlchemy URL, e.g. postgresql+psycopg://app:<password>@postgres:5432/app
    database_url: SecretStr = SecretStr("")

    #: Largest request body accepted, in bytes.
    max_body_bytes: int = Field(default=256 * 1024, ge=1024)
    #: Requests per minute per client IP (all endpoints) and per signed-in user.
    rate_limit_ip: int = Field(default=300, ge=1)
    rate_limit_user: int = Field(default=120, ge=1)
    #: How far in the future a client timestamp may be before it is clamped to now.
    clock_skew_seconds: int = Field(default=300, ge=0)
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"


@lru_cache
def get_settings() -> Settings:
    return Settings()
