"""Reading, updating and merging one user's progress. Every query filters by user id."""

from collections.abc import Callable
from datetime import datetime, timedelta

from fastapi import HTTPException, status
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from api import rules
from api.models import (
    USER_TABLES,
    Answer,
    Base,
    DailyActivity,
    DeletedSubject,
    ExamAttempt,
    FinalAnswer,
    FinalAttempt,
    LessonProgress,
    ReviewItem,
    User,
)
from api.schemas import (
    MAX_DAYS,
    MAX_EXAMS,
    MAX_FINALS,
    MAX_LESSONS,
    MAX_QUESTIONS,
    AnswerIn,
    AnswerOut,
    ExamAttemptModel,
    FinalAnswerModel,
    FinalAttemptModel,
    FinalQuestionModel,
    LessonRecord,
    ProgressState,
    QuestionRecord,
    ReviewItemModel,
)


def load_state(session: Session, user: User) -> ProgressState:
    uid = user.id
    answers = session.scalars(select(Answer).where(Answer.user_id == uid)).all()
    lessons = session.scalars(select(LessonProgress).where(LessonProgress.user_id == uid)).all()
    exams = session.scalars(
        select(ExamAttempt).where(ExamAttempt.user_id == uid).order_by(ExamAttempt.at)
    ).all()
    review = session.scalars(select(ReviewItem).where(ReviewItem.user_id == uid)).all()
    days = session.scalars(
        select(DailyActivity.day).where(DailyActivity.user_id == uid).order_by(DailyActivity.day)
    ).all()
    return ProgressState(
        finals=load_finals(session, uid),
        questions={
            a.question_id: QuestionRecord(
                answer=list(a.answer), correct=a.correct, at=a.at, first_correct=a.first_correct
            )
            for a in answers
        },
        lessons={
            lesson.lesson_id: LessonRecord(
                step=lesson.step,
                steps=lesson.steps,
                updated_at=lesson.updated_at,
                completed_at=lesson.completed_at,
                proficient_at=lesson.proficient_at,
                mastered_at=lesson.mastered_at,
            )
            for lesson in lessons
        },
        exams=[
            ExamAttemptModel(
                component_id=e.component_id,
                answered=e.answered,
                correct=e.correct,
                total=e.total,
                at=e.at,
            )
            for e in exams
        ],
        review={r.question_id: ReviewItemModel(box=r.box, due=r.due) for r in review},
        days=list(days),
        xp=user.xp,
    )


def load_finals(session: Session, uid: int) -> dict[str, FinalAttemptModel]:
    attempts = session.scalars(
        select(FinalAttempt).where(FinalAttempt.user_id == uid).order_by(FinalAttempt.started_at)
    ).all()
    answers: dict[int, dict[str, FinalAnswerModel]] = {}
    for a in session.scalars(select(FinalAnswer).where(FinalAnswer.user_id == uid)):
        answers.setdefault(a.attempt_row_id, {})[a.question_id] = FinalAnswerModel(
            answer=list(a.answer), at=a.at
        )
    return {
        f.attempt_id: FinalAttemptModel(
            syllabus=f.syllabus,  # type: ignore[arg-type]
            started_at=f.started_at,
            updated_at=f.updated_at,
            submitted_at=f.submitted_at,
            questions=[FinalQuestionModel.model_validate(q) for q in f.questions],
            answers=answers.get(f.id, {}),
            flags=list(f.flags),
            correct=f.correct,
            total=f.total,
            passed=f.passed,
        )
        for f in attempts
    }


def _add_day(session: Session, user: User, day: object) -> None:
    session.execute(insert(DailyActivity).values(user_id=user.id, day=day).on_conflict_do_nothing())


def record_answer(session: Session, user: User, body: AnswerIn, now: datetime) -> AnswerOut:
    """Apply one checked answer at the server's time."""
    uid, qid, tz = user.id, body.question_id, body.tz_offset_minutes
    existing = session.scalars(
        select(Answer).where(Answer.user_id == uid, Answer.question_id == qid)
    ).one_or_none()
    item = session.scalars(
        select(ReviewItem).where(ReviewItem.user_id == uid, ReviewItem.question_id == qid)
    ).one_or_none()

    if body.source == "review":
        if body.correct:
            user.xp += rules.XP_REVIEW_CORRECT
        if item is not None:
            box = rules.after_review(item.box, body.correct)
            if box is None:
                session.delete(item)
                item = None
            else:
                item.box, item.due = box, rules.due_at(now, box, tz)
        lesson_id = rules.lesson_of(qid)
        if lesson_id and body.correct:
            lesson = session.scalars(
                select(LessonProgress).where(
                    LessonProgress.user_id == uid, LessonProgress.lesson_id == lesson_id
                )
            ).one_or_none()
            if (
                lesson is not None
                and lesson.proficient_at is not None
                and lesson.mastered_at is None
                and now - lesson.proficient_at >= rules.MASTERY_DELAY
            ):
                lesson.mastered_at = now
    else:
        if existing is None and body.correct:
            user.xp += rules.XP_FIRST_CORRECT
        if not body.correct:
            due = rules.due_at(now, 0, tz)
            if item is None:
                item = ReviewItem(user_id=uid, question_id=qid, box=0, due=due)
                session.add(item)
            else:
                item.box, item.due = 0, due

    if existing is None:
        _ensure_room(session, Answer, uid, MAX_QUESTIONS - 1)
        existing = Answer(
            user_id=uid,
            question_id=qid,
            answer=body.answer,
            correct=body.correct,
            first_correct=body.correct,
            at=now,
        )
        session.add(existing)
    else:
        existing.answer, existing.correct, existing.at = body.answer, body.correct, now

    day = rules.local_day(now, tz)
    _add_day(session, user, day)
    session.flush()
    return AnswerOut(
        question=QuestionRecord(
            answer=list(existing.answer),
            correct=existing.correct,
            at=existing.at,
            first_correct=existing.first_correct,
        ),
        review=ReviewItemModel(box=item.box, due=item.due) if item is not None else None,
        xp=user.xp,
        day=day,
        server_time=now,
    )


def _count(session: Session, table: type[Base], user_id: int) -> int:
    t = table.__table__
    return session.scalar(select(func.count()).select_from(t).where(t.c.user_id == user_id)) or 0


def _ensure_room(session: Session, table: type[Base], user_id: int, limit: int) -> None:
    if _count(session, table, user_id) > limit:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Too much progress data")


def _earlier(a: datetime | None, b: datetime | None) -> datetime | None:
    if a is None:
        return b
    if b is None:
        return a
    return min(a, b)


def merge_state(
    session: Session, user: User, incoming: ProgressState, now: datetime, skew_seconds: int = 300
) -> None:
    """Merge a (possibly partial) document: per record, the later write wins.

    Client times later than the server clock (plus skew) are clamped to now, so a
    wrong device clock cannot pin a record forever.
    """
    limit = now + timedelta(seconds=skew_seconds)

    def clamp(t: datetime) -> datetime:
        return now if t > limit else t

    def clamp_opt(t: datetime | None) -> datetime | None:
        return None if t is None else clamp(t)

    uid = user.id
    answers = {
        a.question_id: a
        for a in session.scalars(
            select(Answer).where(Answer.user_id == uid, Answer.question_id.in_(incoming.questions))
        )
    }
    for qid, rec in incoming.questions.items():
        at = clamp(rec.at)
        old = answers.get(qid)
        if old is None:
            session.add(
                Answer(
                    user_id=uid,
                    question_id=qid,
                    answer=rec.answer,
                    correct=rec.correct,
                    first_correct=rec.first_correct,
                    at=at,
                )
            )
        elif at > old.at:
            old.answer, old.correct, old.at = rec.answer, rec.correct, at
        else:
            old.first_correct = rec.first_correct

    lessons = {
        lesson.lesson_id: lesson
        for lesson in session.scalars(
            select(LessonProgress).where(
                LessonProgress.user_id == uid, LessonProgress.lesson_id.in_(incoming.lessons)
            )
        )
    }
    for lid, lrec in incoming.lessons.items():
        updated = clamp(lrec.updated_at)
        cur = lessons.get(lid)
        if cur is None:
            session.add(
                LessonProgress(
                    user_id=uid,
                    lesson_id=lid,
                    step=lrec.step,
                    steps=lrec.steps,
                    updated_at=updated,
                    completed_at=clamp_opt(lrec.completed_at),
                    proficient_at=clamp_opt(lrec.proficient_at),
                    mastered_at=clamp_opt(lrec.mastered_at),
                )
            )
            continue
        if updated > cur.updated_at:
            cur.step, cur.steps, cur.updated_at = lrec.step, lrec.steps, updated
        cur.completed_at = _earlier(cur.completed_at, clamp_opt(lrec.completed_at))
        cur.proficient_at = _earlier(cur.proficient_at, clamp_opt(lrec.proficient_at))
        cur.mastered_at = _earlier(cur.mastered_at, clamp_opt(lrec.mastered_at))

    items = {
        r.question_id: r
        for r in session.scalars(
            select(ReviewItem).where(
                ReviewItem.user_id == uid, ReviewItem.question_id.in_(incoming.review)
            )
        )
    }
    for qid, ritem in incoming.review.items():
        cur_item = items.get(qid)
        if cur_item is None:
            session.add(ReviewItem(user_id=uid, question_id=qid, box=ritem.box, due=ritem.due))
        elif (ritem.box, ritem.due) < (cur_item.box, cur_item.due):
            # Keep the more cautious schedule: the lower box, then the earlier date.
            cur_item.box, cur_item.due = ritem.box, ritem.due

    seen = {
        (e.component_id, e.at)
        for e in session.scalars(select(ExamAttempt).where(ExamAttempt.user_id == uid))
    }
    for exam in incoming.exams:
        key = (exam.component_id, clamp(exam.at))
        if key not in seen:
            seen.add(key)
            session.add(
                ExamAttempt(
                    user_id=uid,
                    component_id=exam.component_id,
                    answered=exam.answered,
                    correct=exam.correct,
                    total=exam.total,
                    at=key[1],
                )
            )

    for day in incoming.days:
        if day <= (now + timedelta(days=1)).date():
            _add_day(session, user, day)
    user.xp = max(user.xp, incoming.xp)
    for attempt_id, final in incoming.finals.items():
        _merge_final(session, uid, attempt_id, final, clamp)
    session.flush()
    _trim_exams(session, uid)
    _trim_finals(session, uid)
    _check_limits(session, uid)


def _merge_final(
    session: Session,
    uid: int,
    attempt_id: str,
    incoming: FinalAttemptModel,
    clamp: Callable[[datetime], datetime],
) -> None:
    """Merge one attempt, as the browser does (state.ts mergeFinal).

    The question list is fixed at the start. A submitted attempt never changes. While
    open, the copy saved later decides flags and which answers were cleared; answers
    the other copy changed after that still count.
    """
    row = session.scalars(
        select(FinalAttempt).where(
            FinalAttempt.user_id == uid, FinalAttempt.attempt_id == attempt_id
        )
    ).one_or_none()
    asked = {q.id for q in (incoming.questions if row is None else _questions(row))}
    answers = {q: a for q, a in incoming.answers.items() if q in asked}
    flags = list(dict.fromkeys(q for q in incoming.flags if q in asked))
    updated = clamp(incoming.updated_at)
    submitted = clamp(incoming.submitted_at) if incoming.submitted_at else None

    if row is None:
        row = FinalAttempt(
            user_id=uid,
            attempt_id=attempt_id,
            syllabus=incoming.syllabus,
            questions=[q.model_dump(by_alias=True) for q in incoming.questions],
            flags=flags,
            started_at=clamp(incoming.started_at),
            updated_at=updated,
            submitted_at=submitted,
            correct=incoming.correct if submitted else None,
            total=incoming.total if submitted else None,
            passed=incoming.passed if submitted else None,
        )
        session.add(row)
        session.flush()
        for qid, ans in answers.items():
            session.add(_answer_row(uid, row.id, qid, ans, clamp))
        return
    if row.submitted_at is not None:
        return

    current = {
        a.question_id: a
        for a in session.scalars(
            select(FinalAnswer).where(
                FinalAnswer.user_id == uid, FinalAnswer.attempt_row_id == row.id
            )
        )
    }
    if submitted is not None:
        # The submitted copy is what the learner saw scored: take it whole.
        keep: dict[str, FinalAnswerModel] = answers
    elif updated >= row.updated_at:
        # Later copy: its answers stand, plus any answer changed here after it.
        keep = dict(answers)
        for qid, a in current.items():
            newer = qid not in keep or a.at > keep[qid].at
            if a.at > updated and newer:
                keep[qid] = FinalAnswerModel(answer=list(a.answer), at=a.at)
        row.flags, row.updated_at = flags, updated
    else:
        # Earlier copy: only its answers that are newer than ours.
        keep = {q: FinalAnswerModel(answer=list(a.answer), at=a.at) for q, a in current.items()}
        for qid, ans in answers.items():
            if qid not in keep or ans.at > keep[qid].at:
                keep[qid] = ans

    for qid, a in current.items():
        if qid not in keep:
            session.delete(a)
    for qid, ans in keep.items():
        cur = current.get(qid)
        if cur is None:
            session.add(_answer_row(uid, row.id, qid, ans, clamp))
        else:
            cur.answer, cur.at = ans.answer, clamp(ans.at)
    if submitted is not None:
        row.submitted_at, row.updated_at = submitted, max(row.updated_at, updated)
        row.correct, row.total, row.passed = incoming.correct, incoming.total, incoming.passed
        row.flags = flags


def _questions(row: FinalAttempt) -> list[FinalQuestionModel]:
    return [FinalQuestionModel.model_validate(q) for q in row.questions]


def _answer_row(
    uid: int,
    attempt_row_id: int,
    qid: str,
    ans: FinalAnswerModel,
    clamp: Callable[[datetime], datetime],
) -> FinalAnswer:
    return FinalAnswer(
        user_id=uid,
        attempt_row_id=attempt_row_id,
        question_id=qid,
        answer=ans.answer,
        at=clamp(ans.at),
    )


def _trim_finals(session: Session, uid: int) -> None:
    """Keep MAX_FINALS attempts: the oldest submitted ones go first (as in the browser)."""
    keep = (
        select(FinalAttempt.id)
        .where(FinalAttempt.user_id == uid)
        .order_by(FinalAttempt.submitted_at.is_(None).desc(), FinalAttempt.started_at.desc())
        .limit(MAX_FINALS)
    )
    session.execute(
        delete(FinalAttempt).where(FinalAttempt.user_id == uid, FinalAttempt.id.not_in(keep))
    )


def _trim_exams(session: Session, uid: int) -> None:
    keep = (
        select(ExamAttempt.id)
        .where(ExamAttempt.user_id == uid)
        .order_by(ExamAttempt.at.desc())
        .limit(MAX_EXAMS)
    )
    session.execute(
        delete(ExamAttempt).where(ExamAttempt.user_id == uid, ExamAttempt.id.not_in(keep))
    )


def _check_limits(session: Session, uid: int) -> None:
    limits: dict[type[Base], int] = {
        Answer: MAX_QUESTIONS,
        LessonProgress: MAX_LESSONS,
        ReviewItem: MAX_QUESTIONS,
        DailyActivity: MAX_DAYS,
    }
    for table, limit in limits.items():
        if _count(session, table, uid) > limit:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Too much progress data")


def delete_user(session: Session, user: User, sub_hash: str, now: datetime) -> None:
    """Remove every row of the user now, and leave a short-lived tombstone."""
    for table in USER_TABLES:
        session.execute(delete(table).where(table.user_id == user.id))
    session.delete(user)
    session.execute(
        delete(DeletedSubject).where(DeletedSubject.deleted_at < now - timedelta(days=2))
    )
    session.execute(
        insert(DeletedSubject)
        .values(sub_hash=sub_hash, deleted_at=now)
        .on_conflict_do_update(index_elements=[DeletedSubject.sub_hash], set_={"deleted_at": now})
    )
