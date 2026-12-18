declare module 'virtual:content' {
  import type { SyllabusId } from './syllabus'

  export interface ContentLessonSummary {
    id: string
    title: string
    minutes: number
    /** Ids of the lesson's questions (quick checks, then Check), see ids.ts. */
    questionIds: string[]
  }

  export interface ContentComponentSummary {
    syllabus: SyllabusId
    id: string
    title: string
    order: number
    source: string
    summary: string
    /** All lesson ids in the outline, including planned ones without a file yet. */
    lessonIds: string[]
    /** Lessons of other components shown in this one: lesson id → note for this context. */
    shared: Record<string, string>
    /** Titles from the outline, for lessons that are planned but not written yet. */
    planned: Record<string, string>
    /** Lessons that exist, in outline order. */
    lessons: ContentLessonSummary[]
    examQuestionIds: string[]
    hasExam: boolean
    hasLab: boolean
    hasPractice: boolean
    hasCheatsheet: boolean
  }

  export const contentIndex: ContentComponentSummary[]
  export const finalIndex: import('../final/types').FinalSummary[]
  export const loadFinal: Record<
    SyllabusId,
    () => Promise<{ default: import('../final/types').FinalBundle }>
  >
  export const loadComponentContent: Record<
    string,
    () => Promise<{ default: import('./content-types').ComponentBundle }>
  >
}
