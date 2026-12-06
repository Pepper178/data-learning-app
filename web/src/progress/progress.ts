// The only way the UI reads and reports learning activity. LocalProgress keeps it in
// localStorage (task 05); RemoteProgress (task 07) implements the same interface.
import type { FinalScore, NewFinal, ProgressState } from './state'

export type AnswerSource = 'lesson' | 'exam' | 'review'

export interface AnswerEvent {
  questionId: string
  componentId: string
  /** Set for lesson questions. */
  lessonId?: string
  source: AnswerSource
  /** Indexes of the selected options. */
  answer: number[]
  correct: boolean
  /** ISO 8601 timestamp. */
  at: string
}

export interface ExamAttempt {
  componentId: string
  answered: number
  correct: number
  total: number
  at: string
}

/**
 * `ok`: saved in this browser. `unavailable`: storage is blocked, progress lives in
 * memory for this tab only. `reset`: the saved value could not be read and was reset.
 */
export type StorageStatus = 'ok' | 'unavailable' | 'reset'

export type ImportResult = { ok: true } | { ok: false; error: string }

export interface Progress {
  recordAnswer(event: AnswerEvent): void
  /** The step the learner is on (0-based) out of `steps`. */
  recordPosition(lessonId: string, step: number, steps: number): void
  recordLessonComplete(lessonId: string): void
  recordExamAttempt(attempt: ExamAttempt): void

  /** Final tests (task 13): start an attempt with its drawn questions. */
  startFinal(attempt: NewFinal): void
  /** Autosave an answer (empty clears it); ignored once the attempt is submitted. */
  answerFinal(attemptId: string, questionId: string, answer: readonly number[]): void
  flagFinal(attemptId: string, questionId: string, flagged: boolean): void
  submitFinal(attemptId: string, score: FinalScore): void

  /** Current state; the same object until something changes (for useSyncExternalStore). */
  getState(): ProgressState
  subscribe(listener: () => void): () => void
  getStatus(): StorageStatus

  /** All progress as a JSON document the learner can save. */
  exportData(): string
  /** Merge an exported document into the current progress. */
  importData(json: string): ImportResult
}
