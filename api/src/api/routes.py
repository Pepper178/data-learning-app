"""Endpoints under /api. Every handler gets the user from ``CurrentUser`` only."""

import logging
from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select

from api import service
from api.auth import Claims, CurrentUser, DbSession, Now, current_claims, sub_hash
from api.config import Settings
from api.keycloak_admin import IdentityDeleter, IdentityError
from api.models import ReviewItem
from api.schemas import (
    AnswerIn,
    AnswerOut,
    DueOut,
    ExportOut,
    MeOut,
    ProgressResponse,
    ProgressState,
)

router = APIRouter(prefix="/api")
log = logging.getLogger("api")


def app_settings(request: Request) -> Settings:
    settings: Settings = request.app.state.settings
    return settings


SettingsDep = Annotated[Settings, Depends(app_settings)]


def identity_deleter(request: Request) -> IdentityDeleter | None:
    identity: IdentityDeleter | None = request.app.state.identity
    return identity


IdentityDep = Annotated[IdentityDeleter | None, Depends(identity_deleter)]


@router.get("/healthz")
def healthz() -> dict[str, str]:
    """Liveness probe. Returns nothing about users or the system."""
    return {"status": "ok"}


def _me(user: CurrentUser) -> MeOut:
    return MeOut(
        display_name=user.display_name,
        email=user.email,
        created_at=user.created_at,
        imported_at=user.imported_at,
    )


@router.get("/me")
def get_me(user: CurrentUser) -> MeOut:
    return _me(user)


@router.delete("/me", status_code=status.HTTP_204_NO_CONTENT)
def delete_me(
    user: CurrentUser,
    claims: Annotated[Claims, Depends(current_claims)],
    session: DbSession,
    now: Now,
    settings: SettingsDep,
    identity: IdentityDep,
) -> Response:
    """Deletes the sign-in (Keycloak user), then the account and all its data, at once.

    Needs a recent sign-in: an older one gets 403 ``reauth_required`` and the web app
    checks with GitHub again. The Keycloak user goes first, so a failure there leaves
    everything in place and the learner can simply try again.
    """
    fresh = timedelta(seconds=settings.delete_reauth_seconds)
    if claims.auth_time is None or now - claims.auth_time > fresh:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="reauth_required")
    if identity is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Account deletion is not available right now",
        )
    try:
        identity.delete_user(claims.sub)
    except IdentityError as exc:
        log.warning("keycloak user delete failed", extra={"fields": {"reason": str(exc)}})
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="The sign-in could not be deleted just now. Nothing was removed.",
        ) from None
    service.delete_user(session, user, sub_hash(claims.sub), now)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/progress")
def get_progress(user: CurrentUser, session: DbSession, now: Now) -> ProgressResponse:
    return ProgressResponse(progress=service.load_state(session, user), server_time=now)


@router.put("/progress")
def put_progress(
    body: ProgressState, user: CurrentUser, session: DbSession, now: Now, settings: SettingsDep
) -> ProgressResponse:
    """Bulk sync: send changed records; the later write per record wins."""
    service.merge_state(session, user, body, now, settings.clock_skew_seconds)
    return ProgressResponse(progress=service.load_state(session, user), server_time=now)


@router.post("/answers")
def post_answer(body: AnswerIn, user: CurrentUser, session: DbSession, now: Now) -> AnswerOut:
    return service.record_answer(session, user, body, now)


@router.get("/review/due")
def review_due(user: CurrentUser, session: DbSession, now: Now) -> DueOut:
    ids = session.scalars(
        select(ReviewItem.question_id)
        .where(ReviewItem.user_id == user.id, ReviewItem.due <= now)
        .order_by(ReviewItem.due, ReviewItem.question_id)
    ).all()
    return DueOut(question_ids=list(ids), server_time=now)


@router.post("/import")
def import_progress(
    body: ProgressState, user: CurrentUser, session: DbSession, now: Now, settings: SettingsDep
) -> ProgressResponse:
    """Merge the browser's anonymous progress into the account, once."""
    if user.imported_at is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Browser progress was already imported")
    service.merge_state(session, user, body, now, settings.clock_skew_seconds)
    user.imported_at = now
    return ProgressResponse(progress=service.load_state(session, user), server_time=now)


@router.get("/export")
def export(user: CurrentUser, session: DbSession, now: Now) -> ExportOut:
    """Everything stored about the caller, as one JSON document."""
    return ExportOut(exported_at=now, user=_me(user), progress=service.load_state(session, user))
