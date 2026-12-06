import type { ComponentBundle } from './content-types'
import { parseQuestionId } from './ids'
import type { Question } from './schema'

export interface FoundQuestion {
  question: Question
  /** Lesson title, or undefined for exam questions. */
  lessonTitle?: string
  lessonId?: string
  /** 1-based step for linking back into the lesson. */
  step?: number
}

/** The question a saved id points to, if the content still has it. */
export function findQuestion(
  bundle: ComponentBundle,
  questionId: string,
): FoundQuestion | undefined {
  const parsed = parseQuestionId(questionId)
  // Final-test questions live in the syllabus's final bundle (final/bundle.ts).
  if (!parsed || parsed.kind === 'bank' || parsed.kind === 'cross') return undefined
  if (parsed.kind === 'exam') {
    const question = bundle.exam?.questions[parsed.index]
    return question ? { question } : undefined
  }
  const lesson = bundle.lessons.find((l) => l.id === parsed.lessonId)
  const step = lesson?.steps[parsed.step]
  if (!lesson || !step) return undefined
  const question =
    parsed.kind === 'quick'
      ? step.part === 'learn'
        ? step.check
        : undefined
      : step.part === 'check'
        ? step.questions[parsed.index]
        : undefined
  return question
    ? { question, lessonTitle: lesson.title, lessonId: lesson.id, step: parsed.step + 1 }
    : undefined
}
