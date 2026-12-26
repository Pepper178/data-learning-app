"""FastAPI application entry point."""

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from api.auth import TokenVerifier, reject_all
from api.config import Settings, get_settings
from api.db import Database
from api.keycloak_admin import IdentityDeleter, KeycloakAdmin
from api.limits import BodySizeLimit, InFlightLimit, IpRateLimit, RateLimiter
from api.observability import RequestLog, configure_logging, metrics
from api.oidc import JwtVerifier
from api.routes import router

log = logging.getLogger("api")


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings.log_level)
    app = FastAPI(
        title="data-learning-app API",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )
    app.state.settings = settings
    app.state.db = Database(settings.database_url.get_secret_value())
    verifier: TokenVerifier = reject_all
    if settings.oidc_issuer and settings.oidc_jwks_url:
        verifier = JwtVerifier(
            settings.oidc_issuer,
            settings.oidc_jwks_url,
            audience=settings.oidc_audience,
            client_id=settings.oidc_client_id,
        )
    app.state.verifier = verifier
    identity: IdentityDeleter | None = None
    secret = settings.kc_admin_client_secret.get_secret_value()
    if settings.kc_admin_url and secret:
        identity = KeycloakAdmin(
            settings.kc_admin_url, settings.kc_realm, settings.kc_admin_client_id, secret
        )
    app.state.identity = identity
    app.state.user_limiter = RateLimiter(settings.rate_limit_user)
    app.state.in_flight = InFlightLimit(settings.max_in_flight_user)
    app.state.ip_limiter = RateLimiter(settings.rate_limit_ip)
    app.include_router(router)
    app.add_api_route("/api/metrics", metrics, methods=["GET"], include_in_schema=False)

    @app.exception_handler(RequestValidationError)
    async def validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        # Field locations and reasons only: never echo the submitted values back.
        errors = [
            {"loc": list(e.get("loc", ())), "msg": e.get("msg", ""), "type": e.get("type", "")}
            for e in exc.errors()
        ]
        return JSONResponse({"detail": errors[:20]}, status_code=422)

    @app.exception_handler(StarletteHTTPException)
    async def http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        return JSONResponse(
            {"detail": exc.detail if exc.status_code < 500 else "Internal server error"},
            status_code=exc.status_code,
            headers=exc.headers,
        )

    @app.exception_handler(Exception)
    async def unexpected(request: Request, exc: Exception) -> JSONResponse:
        log.error(
            "unhandled error",
            exc_info=exc,
            extra={"fields": {"request_id": request.scope.get("state", {}).get("request_id")}},
        )
        return JSONResponse({"detail": "Internal server error"}, status_code=500)

    # Outermost first: log every request, then refuse floods, then oversized bodies.
    app.add_middleware(BodySizeLimit, max_bytes=settings.max_body_bytes)
    app.add_middleware(IpRateLimit, limiter=app.state.ip_limiter)
    app.add_middleware(RequestLog)
    return app


app = create_app()
