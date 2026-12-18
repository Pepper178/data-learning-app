// The saved progress document and the pure rules that update it. Everything here is
// deterministic: time comes from the event (`at`), never from the clock.
// zod/mini: the same validation as zod, tree-shakable, so it stays small in the app bundle.
import { z } from 'zod/mini'

import { parseQuestionId } from '../content/ids'
import type { Catalog } from './catalog'
import type { AnswerEvent, ExamAttempt } from './progress'
import { dueAt, reviewed, wrongAnswer } from './review'
import { DAY_MS, localDay } from './time'
import { SYLLABUS_IDS, type SyllabusId } from '../content/syllabus-ids'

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
export const MAX_FINALS = 30
export const MAX_FINAL_QUESTIONS = 100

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

const optionIndexes = z.array(z.int().check(z.minimum(0), z.maximum(9))).check(z.maxLength(10))

/** One question of a final-test attempt, with the option order it is shown in. */
const finalQuestion = z.strictObject({ id, order: optionIndexes })

const finalAnswer = z.strictObject({ answer: optionIndexes, at: iso })

const finalAttempt = z.strictObject({
  syllabus: z.enum(SYLLABUS_IDS),
  startedAt: iso,
  /** Last change to answers or flags; the later copy's flags win when merging. */
  updatedAt: iso,
  submittedAt: z.optional(iso),
  questions: z.array(finalQuestion).check(z.minLength(1), z.maxLength(MAX_FINAL_QUESTIONS)),
  answers: limitedRecord(finalAnswer, MAX_FINAL_QUESTIONS),
  flags: z.array(id).check(z.maxLength(MAX_FINAL_QUESTIONS)),
  /** Set on submit, so history keeps the score it showed. */
  correct: z.optional(count),
  total: z.optional(count),
  passed: z.optional(z.boolean()),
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
  /** Final-test attempts by attempt id (task 13). Absent in documents saved before. */
  finals: z.optional(limitedRecord(finalAttempt, MAX_FINALS)),
})

export type ProgressState = z.infer<typeof stateSchema>
export type FinalAttempt = z.infer<typeof finalAttempt>
export type FinalAttemptQuestion = z.infer<typeof finalQuestion>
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
  return parsed && (parsed.kind === 'quick' || parsed.kind === 'check')
    ? parsed.lessonId
    : undefined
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
  const finals = mergeFinals(a.finals ?? {}, b.finals ?? {})
  return {
    version: STATE_VERSION,
    questions: Object.fromEntries(kept),
    lessons,
    exams,
    review,
    days,
    xp: Math.max(a.xp, b.xp),
    ...(Object.keys(finals).length > 0 && { finals }),
  }
}

/** Merge two copies of one attempt (two devices, or an import). */
export function mergeFinal(a: FinalAttempt, b: FinalAttempt): FinalAttempt {
  // A submitted copy is final: its answers and score are what the learner saw.
  const submitted = [a, b]
    .filter((x) => x.submittedAt)
    .sort((x, y) => (x.submittedAt ?? '').localeCompare(y.submittedAt ?? ''))[0]
  if (submitted) return submitted
  const answers = { ...a.answers }
  for (const [q, ans] of Object.entries(b.answers)) {
    const mine = answers[q]
    if (!mine || mine.at < ans.at) answers[q] = ans
  }
  const [older, newer] = a.updatedAt <= b.updatedAt ? [a, b] : [b, a]
  // The question list never changes after the start; keep the first one.
  const first = a.startedAt <= b.startedAt ? a : b
  return {
    ...newer,
    startedAt: first.startedAt,
    questions: first.questions,
    answers,
    updatedAt: newer.updatedAt > older.updatedAt ? newer.updatedAt : older.updatedAt,
  }
}

export function mergeFinals(
  a: Record<string, FinalAttempt>,
  b: Record<string, FinalAttempt>,
): Record<string, FinalAttempt> {
  const out = { ...a }
  for (const [id, attempt] of Object.entries(b)) {
    const mine = out[id]
    out[id] = mine ? mergeFinal(mine, attempt) : attempt
  }
  return trimFinals(out)
}

/** Keep at most MAX_FINALS attempts: drop the oldest submitted ones first. */
function trimFinals(finals: Record<string, FinalAttempt>): Record<string, FinalAttempt> {
  const entries = Object.entries(finals)
  if (entries.length <= MAX_FINALS) return finals
  const drop = entries
    .sort(([, x], [, y]) => {
      const done = Number(!x.submittedAt) - Number(!y.submittedAt)
      return done || x.startedAt.localeCompare(y.startedAt)
    })
    .slice(0, entries.length - MAX_FINALS)
    .map(([id]) => id)
  return Object.fromEntries(entries.filter(([id]) => !drop.includes(id)))
}

export interface NewFinal {
  id: string
  syllabus: SyllabusId
  questions: FinalAttemptQuestion[]
}

export function applyFinalStart(prev: ProgressState, attempt: NewFinal, at: Date): ProgressState {
  if (prev.finals?.[attempt.id]) return prev
  const now = at.toISOString()
  const finals = trimFinals({
    ...prev.finals,
    [attempt.id]: {
      syllabus: attempt.syllabus,
      startedAt: now,
      updatedAt: now,
      questions: attempt.questions.slice(0, MAX_FINAL_QUESTIONS),
      answers: {},
      flags: [],
    },
  })
  return { ...prev, finals }
}

function updateOpen(
  prev: ProgressState,
  attemptId: string,
  change: (a: FinalAttempt) => FinalAttempt | undefined,
): ProgressState {
  const attempt = prev.finals?.[attemptId]
  if (!attempt || attempt.submittedAt) return prev
  const next = change(attempt)
  if (!next) return prev
  return { ...prev, finals: { ...prev.finals, [attemptId]: next } }
}

const inAttempt = (a: FinalAttempt, questionId: string) =>
  a.questions.some((q) => q.id === questionId)

/** Autosave one answer; an empty answer clears it. Submitted attempts never change. */
export function applyFinalAnswer(
  prev: ProgressState,
  attemptId: string,
  questionId: string,
  answer: readonly number[],
  at: Date,
): ProgressState {
  return updateOpen(prev, attemptId, (a) => {
    if (!inAttempt(a, questionId)) return undefined
    const answers = Object.fromEntries(Object.entries(a.answers).filter(([q]) => q !== questionId))
    if (answer.length > 0)
      answers[questionId] = {
        answer: [...answer].sort((x, y) => x - y).slice(0, 10),
        at: at.toISOString(),
      }
    return { ...a, answers, updatedAt: at.toISOString() }
  })
}

export function applyFinalFlag(
  prev: ProgressState,
  attemptId: string,
  questionId: string,
  flagged: boolean,
  at: Date,
): ProgressState {
  return updateOpen(prev, attemptId, (a) => {
    if (!inAttempt(a, questionId) || a.flags.includes(questionId) === flagged) return undefined
    const flags = flagged ? [...a.flags, questionId] : a.flags.filter((q) => q !== questionId)
    return { ...a, flags, updatedAt: at.toISOString() }
  })
}

export interface FinalScore {
  correct: number
  total: number
  passed: boolean
  /** Questions answered wrongly or not at all: they enter the review queue. */
  wrong: readonly string[]
}

/** Submit: store the score, and send every wrong or unanswered question to review. */
export function applyFinalSubmit(
  prev: ProgressState,
  attemptId: string,
  score: FinalScore,
  at: Date,
): ProgressState {
  const attempt = prev.finals?.[attemptId]
  if (!attempt || attempt.submittedAt) return prev
  const now = at.toISOString()
  const review = { ...prev.review }
  for (const q of score.wrong) {
    if (Object.keys(review).length >= MAX_QUESTIONS && !review[q]) break
    review[q] = wrongAnswer(at)
  }
  return {
    ...prev,
    review,
    days: addDay(prev.days, at),
    finals: {
      ...prev.finals,
      [attemptId]: {
        ...attempt,
        submittedAt: now,
        updatedAt: now,
        correct: Math.min(score.correct, 1000),
        total: Math.min(score.total, 1000),
        passed: score.passed,
      },
    },
  }
}
