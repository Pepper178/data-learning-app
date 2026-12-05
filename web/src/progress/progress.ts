// The only way the UI reports learning activity. Task 05 implements it with
// LocalProgress (localStorage) and task 07 with RemoteProgress; until then the
// app uses a no-op implementation.

export type AnswerSource = 'lesson' | 'exam'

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

export interface Progress {
  recordAnswer(event: AnswerEvent): void
  /** The step the learner is on (0-based) out of `steps`. */
  recordPosition(lessonId: string, step: number, steps: number): void
  recordLessonComplete(lessonId: string): void
  recordExamAttempt(attempt: ExamAttempt): void
}

export const noopProgress: Progress = {
  recordAnswer: () => {},
  recordPosition: () => {},
  recordLessonComplete: () => {},
  recordExamAttempt: () => {},
}
