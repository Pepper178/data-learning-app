"""Request and response bodies. Strict: unknown fields are rejected, sizes are capped.

The progress document mirrors the browser's (web/src/progress/state.ts, version 1),
in camelCase, so a browser export can be imported as is.
"""

from datetime import date
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints
from pydantic.alias_generators import to_camel

MAX_QUESTIONS = 5000
MAX_LESSONS = 1000
MAX_EXAMS = 200
MAX_DAYS = 3660

QuestionId = Annotated[
    str, StringConstraints(min_length=1, max_length=200, pattern=r"^[a-z0-9][a-z0-9/#-]*$")
]
LessonId = Annotated[
    str, StringConstraints(max_length=200, pattern=r"^[a-z0-9-]+/\d{2}-[a-z0-9-]+$")
]
ComponentId = Annotated[
    str, StringConstraints(min_length=1, max_length=60, pattern=r"^[a-z0-9-]+$")
]
Count = Annotated[int, Field(ge=0, le=1000)]
OptionIndexes = Annotated[list[Annotated[int, Field(ge=0, le=9)]], Field(max_length=10)]


class ApiModel(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        alias_generator=to_camel,
        populate_by_name=True,
        str_max_length=1000,
    )


class QuestionRecord(ApiModel):
    answer: OptionIndexes
    correct: bool
    at: AwareDatetime
    first_correct: bool


class LessonRecord(ApiModel):
    step: Count
    steps: Count
    updated_at: AwareDatetime
    completed_at: AwareDatetime | None = None
    proficient_at: AwareDatetime | None = None
    mastered_at: AwareDatetime | None = None


class ReviewItemModel(ApiModel):
    box: Annotated[int, Field(ge=0, le=2)]
    due: AwareDatetime


class ExamAttemptModel(ApiModel):
    component_id: ComponentId
    answered: Count
    correct: Count
    total: Count
    at: AwareDatetime


class ProgressState(ApiModel):
    """A whole or partial progress document; records not sent are left unchanged."""

    version: Literal[1] = 1
    questions: Annotated[dict[QuestionId, QuestionRecord], Field(max_length=MAX_QUESTIONS)] = {}
    lessons: Annotated[dict[LessonId, LessonRecord], Field(max_length=MAX_LESSONS)] = {}
    exams: Annotated[list[ExamAttemptModel], Field(max_length=MAX_EXAMS)] = []
    review: Annotated[dict[QuestionId, ReviewItemModel], Field(max_length=MAX_QUESTIONS)] = {}
    days: Annotated[list[date], Field(max_length=MAX_DAYS)] = []
    xp: Annotated[int, Field(ge=0, le=10_000_000)] = 0


class ProgressResponse(ApiModel):
    progress: ProgressState
    server_time: AwareDatetime


class AnswerIn(ApiModel):
    question_id: QuestionId
    source: Literal["lesson", "exam", "review"]
    answer: OptionIndexes
    correct: bool
    #: Minutes east of UTC in the learner's zone (-getTimezoneOffset() in a browser),
    #: so streak days and review dates follow the learner's local calendar.
    tz_offset_minutes: Annotated[int, Field(ge=-840, le=840)] = 0


class AnswerOut(ApiModel):
    question: QuestionRecord
    review: ReviewItemModel | None
    xp: int
    day: date
    server_time: AwareDatetime


class DueOut(ApiModel):
    question_ids: list[str]
    server_time: AwareDatetime


class MeOut(ApiModel):
    display_name: str | None
    email: str | None
    created_at: AwareDatetime
    imported_at: AwareDatetime | None


class ExportOut(ApiModel):
    kind: Literal["data-learning-app/account-export"] = "data-learning-app/account-export"
    exported_at: AwareDatetime
    user: MeOut
    progress: ProgressState
