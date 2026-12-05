// The saved progress document and the pure rules that update it. Everything here is
// deterministic: time comes from the event (`at`), never from the clock.
// zod/mini: the same validation as zod, tree-shakable, so it stays small in the app bundle.
import { z } from 'zod/mini'

import { parseQuestionId } from '../content/ids'
import type { Catalog } from './catalog'
import type { AnswerEvent, ExamAttempt } from './progress'
import { dueAt, reviewed, wrongAnswer } from './review'
import { DAY_MS, localDay } from './time'

export const STATE_VERSION = 1

/** XP for a correct first answer to a question, and for a correct review. */
export const XP_FIRST_CORRECT = 10
export const XP_REVIEW_CORRECT = 5
/** A review this long after reaching proficient makes a lesson mastered. */
export const MASTERY_DELAY_DAYS = 3

// Limits keep a tampered or runaway document from filling storage or memory.
const MAX_QUESTIONS = 5000
const MAX_LESSONS = 1000
const MAX_EXAMS = 200
const MAX_DAYS = 3660

const id = z.string().check(z.minLength(1), z.maxLength(200))
const iso = z.iso.datetime({ offset: true })
const day = z.string().check(z.regex(/^\d{4}-\d{2}-\d{2}$/))
const count = z.int().check(z.minimum(0), z.maximum(1000))
const limitedRecord = <T extends z.ZodMiniType>(value: T, max: number) =>
  z.record(id, value).check(z.refine((r) => Object.keys(r).length <= max, `at most ${max} entries`))

const questionRecord = z.strictObject({
  answer: z.array(z.int().check(z.minimum(0), z.maximum(9))).check(z.maxLength(10)),
  correct: z.boolean(),
  at: iso,
  /** Whether the very first answer to this question was correct. */
  firstCorrect: z.boolean(),
})

const lessonRecord = z.strictObject({
  step: count,
  steps: count,
  updatedAt: iso,
  completedAt: z.optional(iso),
  proficientAt: z.optional(iso),
  masteredAt: z.optional(iso),
})

const reviewItem = z.strictObject({
  box: z.int().check(z.minimum(0), z.maximum(2)),
  due: iso,
})

const examAttempt = z.strictObject({
  componentId: id,
  answered: count,
  correct: count,
  total: count,
  at: iso,
})

export const stateSchema = z.strictObject({
  version: z.literal(STATE_VERSION),
  questions: limitedRecord(questionRecord, MAX_QUESTIONS),
  lessons: limitedRecord(lessonRecord, MAX_LESSONS),
  exams: z.array(examAttempt).check(z.maxLength(MAX_EXAMS)),
  review: limitedRecord(reviewItem, MAX_QUESTIONS),
  /** Local days (YYYY-MM-DD) with at least one checked answer, ascending. */
  days: z.array(day).check(z.maxLength(MAX_DAYS)),
  xp: z.int().check(z.minimum(0), z.maximum(10_000_000)),
})

export type ProgressState = z.infer<typeof stateSchema>
export type QuestionRecord = z.infer<typeof questionRecord>
export type LessonRecord = z.infer<typeof lessonRecord>
export type ReviewItem = z.infer<typeof reviewItem>

export function emptyState(): ProgressState {
  return {
    version: STATE_VERSION,
    questions: {},
    lessons: {},
    exams: [],
    review: {},
    days: [],
    xp: 0,
  }
}

/** A valid state from untrusted JSON-parsed data, or undefined. */
export function parseState(data: unknown): ProgressState | undefined {
  const result = stateSchema.safeParse(data)
  return result.success ? result.data : undefined
}

function addDay(days: readonly string[], at: Date): string[] {
  const d = localDay(at)
  if (days.includes(d)) return [...days]
  return [...days, d].sort().slice(-MAX_DAYS)
}

function lessonOf(questionId: string): string | undefined {
  const parsed = parseQuestionId(questionId)
  return parsed && parsed.kind !== 'exam' ? parsed.lessonId : undefined
}

function allCorrect(questions: ProgressState['questions'], ids: readonly string[]): boolean {
  return ids.length > 0 && ids.every((q) => questions[q]?.correct === true)
}

/**
 * Mark a lesson proficient at `at` (once) and schedule its mastery review: the
 * lesson's last question, MASTERY_DELAY_DAYS later, unless one of its questions is
 * already waiting in the review queue.
 */
function markProficient(state: ProgressState, lessonId: string, catalog: Catalog, at: Date) {
  const lesson = state.lessons[lessonId] ?? { step: 0, steps: 0, updatedAt: at.toISOString() }
  if (lesson.proficientAt) return
  state.lessons[lessonId] = { ...lesson, proficientAt: at.toISOString() }
  const ids = catalog.lessonQuestions(lessonId) ?? []
  const seed = ids[ids.length - 1]
  if (seed && !ids.some((q) => state.review[q])) {
    state.review[seed] = { box: 1, due: dueAt(at, 1) }
  }
}

export function applyAnswer(
  prev: ProgressState,
  event: AnswerEvent,
  catalog: Catalog,
): ProgressState {
  const at = new Date(event.at)
  if (Number.isNaN(at.getTime())) return prev
  const state: ProgressState = {
    ...prev,
    questions: { ...prev.questions },
    lessons: { ...prev.lessons },
    review: { ...prev.review },
    days: addDay(prev.days, at),
  }
  const qid = event.questionId
  const before = prev.questions[qid]
  const lessonId = event.lessonId ?? lessonOf(qid)

  if (event.source === 'review') {
    if (event.correct) state.xp += XP_REVIEW_CORRECT
    const item = prev.review[qid]
    if (item) {
      const next = reviewed(item, event.correct, at)
      state.review = next
        ? { ...state.review, [qid]: next }
        : Object.fromEntries(Object.entries(state.review).filter(([q]) => q !== qid))
    }
    const lesson = lessonId ? state.lessons[lessonId] : undefined
    if (
      lessonId &&
      lesson?.proficientAt &&
      !lesson.masteredAt &&
      event.correct &&
      at.getTime() - Date.parse(lesson.proficientAt) >= MASTERY_DELAY_DAYS * DAY_MS
    ) {
      state.lessons[lessonId] = { ...lesson, masteredAt: event.at }
    }
  } else {
    if (!before && event.correct) state.xp += XP_FIRST_CORRECT
    if (!event.correct) state.review[qid] = wrongAnswer(at)
  }

  if (Object.keys(state.questions).length >= MAX_QUESTIONS && !before) return state
  state.questions[qid] = {
    answer: event.answer.slice(0, 10),
    correct: event.correct,
    at: event.at,
    firstCorrect: before ? before.firstCorrect : event.correct,
  }

  if (lessonId) {
    const ids = catalog.lessonQuestions(lessonId)
    if (ids && allCorrect(state.questions, ids)) markProficient(state, lessonId, catalog, at)
  } else if (event.source === 'exam') {
    // Every exam question of a component correct: all its lessons count as proficient.
    if (allCorrect(state.questions, catalog.examQuestions(event.componentId))) {
      for (const l of catalog.lessonsOf(event.componentId)) markProficient(state, l, catalog, at)
    }
  }
  return state
}

export function applyPosition(
  prev: ProgressState,
  lessonId: string,
  step: number,
  steps: number,
  at: Date,
): ProgressState {
  const lesson = prev.lessons[lessonId]
  if (!lesson && Object.keys(prev.lessons).length >= MAX_LESSONS) return prev
  if (lesson?.step === step && lesson.steps === steps) return prev
  const clamp = (n: number) => Math.max(0, Math.min(1000, Math.trunc(n)))
  return {
    ...prev,
    lessons: {
      ...prev.lessons,
      [lessonId]: {
        ...lesson,
        step: clamp(step),
        steps: clamp(steps),
        updatedAt: at.toISOString(),
      },
    },
  }
}

export function applyLessonComplete(
  prev: ProgressState,
  lessonId: string,
  at: Date,
): ProgressState {
  const lesson = prev.lessons[lessonId] ?? { step: 0, steps: 0, updatedAt: at.toISOString() }
  return {
    ...prev,
    lessons: {
      ...prev.lessons,
      [lessonId]: {
        ...lesson,
        updatedAt: at.toISOString(),
        completedAt: lesson.completedAt ?? at.toISOString(),
      },
    },
  }
}

export function applyExamAttempt(prev: ProgressState, attempt: ExamAttempt): ProgressState {
  return { ...prev, exams: [...prev.exams, attempt].slice(-MAX_EXAMS) }
}

const earlier = (a?: string, b?: string) => (!a ? b : !b ? a : a <= b ? a : b)

/**
 * Combine two progress documents (import, and in task 07 the first sign-in).
 * Per question the later answer wins but "first answer correct" comes from the
 * earlier one; milestones keep their earliest time; XP keeps the larger total
 * (the same answers may be in both).
 */
export function mergeStates(a: ProgressState, b: ProgressState): ProgressState {
  const questions = { ...a.questions }
  for (const [q, rb] of Object.entries(b.questions)) {
    const ra = questions[q]
    if (!ra) questions[q] = rb
    else {
      const [first, last] = ra.at <= rb.at ? [ra, rb] : [rb, ra]
      questions[q] = { ...last, firstCorrect: first.firstCorrect }
    }
  }
  const lessons = { ...a.lessons }
  for (const [l, lb] of Object.entries(b.lessons)) {
    const la = lessons[l]
    if (!la) lessons[l] = lb
    else {
      const latest = la.updatedAt >= lb.updatedAt ? la : lb
      const merged: LessonRecord = {
        step: latest.step,
        steps: latest.steps,
        updatedAt: latest.updatedAt,
      }
      const completedAt = earlier(la.completedAt, lb.completedAt)
      const proficientAt = earlier(la.proficientAt, lb.proficientAt)
      const masteredAt = earlier(la.masteredAt, lb.masteredAt)
      if (completedAt) merged.completedAt = completedAt
      if (proficientAt) merged.proficientAt = proficientAt
      if (masteredAt) merged.masteredAt = masteredAt
      lessons[l] = merged
    }
  }
  const review = { ...a.review }
  for (const [q, ib] of Object.entries(b.review)) {
    const ia = review[q]
    // Keep the more cautious schedule: the lower box, then the earlier due date.
    review[q] = !ia || ib.box < ia.box || (ib.box === ia.box && ib.due < ia.due) ? ib : ia
  }
  const seen = new Set<string>()
  const exams = [...a.exams, ...b.exams]
    .filter((e) => {
      const key = `${e.componentId}|${e.at}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .sort((x, y) => x.at.localeCompare(y.at))
    .slice(-MAX_EXAMS)
  const days = [...new Set([...a.days, ...b.days])].sort().slice(-MAX_DAYS)
  // The result must still fit the limits: keep the most recent answers.
  const kept = Object.entries(questions)
    .sort(([, x], [, y]) => y.at.localeCompare(x.at))
    .slice(0, MAX_QUESTIONS)
  return {
    version: STATE_VERSION,
    questions: Object.fromEntries(kept),
    lessons,
    exams,
    review,
    days,
    xp: Math.max(a.xp, b.xp),
  }
}
