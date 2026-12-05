"""Tables. Every user-owned table has ``user_id`` (FK, cascade delete) first in an index."""

from datetime import date, datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    MetaData,
    SmallInteger,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

NAMING = {
    "ix": "ix_%(table_name)s_%(column_0_N_name)s",
    "uq": "uq_%(table_name)s_%(column_0_N_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}

Timestamp = DateTime(timezone=True)


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING)


def user_fk() -> Mapped[int]:
    return mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    #: Keycloak subject id: the only link to the identity.
    kc_sub: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)
    display_name: Mapped[str | None] = mapped_column(String(200))
    email: Mapped[str | None] = mapped_column(String(320))
    xp: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    #: When anonymous browser progress was merged in (allowed once).
    imported_at: Mapped[datetime | None] = mapped_column(Timestamp)
    created_at: Mapped[datetime] = mapped_column(
        Timestamp, nullable=False, server_default=func.now()
    )


class Answer(Base):
    """Latest answer per question (the browser keeps the same shape)."""

    __tablename__ = "answers"
    __table_args__ = (UniqueConstraint("user_id", "question_id"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = user_fk()
    question_id: Mapped[str] = mapped_column(String(200), nullable=False)
    answer: Mapped[list[int]] = mapped_column(ARRAY(SmallInteger), nullable=False)
    correct: Mapped[bool] = mapped_column(Boolean, nullable=False)
    first_correct: Mapped[bool] = mapped_column(Boolean, nullable=False)
    at: Mapped[datetime] = mapped_column(Timestamp, nullable=False)


class LessonProgress(Base):
    __tablename__ = "lesson_progress"
    __table_args__ = (UniqueConstraint("user_id", "lesson_id"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = user_fk()
    lesson_id: Mapped[str] = mapped_column(String(200), nullable=False)
    step: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    steps: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(Timestamp, nullable=False)
    completed_at: Mapped[datetime | None] = mapped_column(Timestamp)
    proficient_at: Mapped[datetime | None] = mapped_column(Timestamp)
    mastered_at: Mapped[datetime | None] = mapped_column(Timestamp)


class ExamAttempt(Base):
    __tablename__ = "exam_attempts"
    __table_args__ = (Index(None, "user_id", "at"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = user_fk()
    component_id: Mapped[str] = mapped_column(String(200), nullable=False)
    answered: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    correct: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    total: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    at: Mapped[datetime] = mapped_column(Timestamp, nullable=False)


class ReviewItem(Base):
    __tablename__ = "review_items"
    __table_args__ = (
        UniqueConstraint("user_id", "question_id"),
        Index(None, "user_id", "due"),
        CheckConstraint("box BETWEEN 0 AND 2", name="box_range"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = user_fk()
    question_id: Mapped[str] = mapped_column(String(200), nullable=False)
    box: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    due: Mapped[datetime] = mapped_column(Timestamp, nullable=False)


class DailyActivity(Base):
    """Local calendar days (the learner's own time zone) with at least one answer."""

    __tablename__ = "daily_activity"
    __table_args__ = (UniqueConstraint("user_id", "day"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = user_fk()
    day: Mapped[date] = mapped_column(Date, nullable=False)


class DeletedSubject(Base):
    """Tokens issued before an account was deleted must not recreate it.

    Holds a SHA-256 of the subject id, kept for two days (longer than any token
    lives), then purged. Not linked to any user row.
    """

    __tablename__ = "deleted_subjects"

    sub_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    deleted_at: Mapped[datetime] = mapped_column(Timestamp, nullable=False)


#: Tables that hold one user's data, for export, deletion and isolation tests.
USER_TABLES = (Answer, LessonProgress, ExamAttempt, ReviewItem, DailyActivity)
