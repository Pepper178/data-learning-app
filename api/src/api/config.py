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
    #: Requests one user may have running at once; the database pool holds 10 connections.
    max_in_flight_user: int = 4
    #: How far in the future a client timestamp may be before it is clamped to now.
    clock_skew_seconds: int = Field(default=300, ge=0)
    #: Keycloak realm issuer as the browser sees it, e.g. https://learn.example.org/auth/realms/learn
    oidc_issuer: str = ""
    #: Where the API fetches the realm keys (internal URL), e.g.
    #: http://keycloak:8080/auth/realms/learn/protocol/openid-connect/certs
    oidc_jwks_url: str = ""
    oidc_audience: str = "api"
    oidc_client_id: str = "web"
    #: Keycloak base URL on the internal network, for deleting a learner's sign-in, e.g.
    #: http://keycloak:8080/auth. Empty (or no secret): DELETE /me answers 503.
    kc_admin_url: str = ""
    kc_realm: str = "learn"
    kc_admin_client_id: str = "api-admin"
    kc_admin_client_secret: SecretStr = SecretStr("")
    #: DELETE /me needs a sign-in at most this old (the web app re-checks with GitHub).
    delete_reauth_seconds: int = Field(default=600, ge=30)
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"


@lru_cache
def get_settings() -> Settings:
    return Settings()
