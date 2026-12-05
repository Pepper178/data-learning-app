"""Endpoints under /api. Every handler gets the user from ``CurrentUser`` only."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select

from api import service
from api.auth import Claims, CurrentUser, DbSession, Now, current_claims, sub_hash
from api.config import Settings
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


def app_settings(request: Request) -> Settings:
    settings: Settings = request.app.state.settings
    return settings


SettingsDep = Annotated[Settings, Depends(app_settings)]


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
) -> Response:
    """Deletes the account and all its data immediately. The web app then signs out."""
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
