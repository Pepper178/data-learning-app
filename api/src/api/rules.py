"""The same progress rules as the browser (web/src/progress), with the server's clock."""

import re
from datetime import UTC, date, datetime, timedelta, timezone

#: Days until the next review, per Leitner box.
INTERVALS = (1, 3, 7)
LAST_BOX = len(INTERVALS) - 1
XP_FIRST_CORRECT = 10
XP_REVIEW_CORRECT = 5
MASTERY_DELAY = timedelta(days=3)

_LESSON_Q = re.compile(r"^([a-z0-9-]+/\d{2}-[a-z0-9-]+)#s\d+(?:q\d+)?$")


def lesson_of(question_id: str) -> str | None:
    m = _LESSON_Q.match(question_id)
    return m.group(1) if m else None


def local_day(at: datetime, tz_offset_minutes: int) -> date:
    return at.astimezone(timezone(timedelta(minutes=tz_offset_minutes))).date()


def due_at(at: datetime, box: int, tz_offset_minutes: int) -> datetime:
    """Local midnight, ``INTERVALS[box]`` days after the local day of ``at``."""
    zone = timezone(timedelta(minutes=tz_offset_minutes))
    day = at.astimezone(zone).date() + timedelta(days=INTERVALS[min(box, LAST_BOX)])
    return datetime(day.year, day.month, day.day, tzinfo=zone).astimezone(UTC)


def after_review(box: int, correct: bool) -> int | None:
    """The next box after a review answer; None when the question retires."""
    if not correct:
        return 0
    return None if box + 1 > LAST_BOX else box + 1
