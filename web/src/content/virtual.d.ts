declare module 'virtual:content' {
  import type { SyllabusId } from './syllabus'

  export interface ContentLessonSummary {
    id: string
    title: string
    minutes: number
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
    /** Lessons that exist, in outline order. */
    lessons: ContentLessonSummary[]
    hasExam: boolean
    hasLab: boolean
    hasCheatsheet: boolean
  }

  export const contentIndex: ContentComponentSummary[]
  export const loadComponentContent: Record<
    string,
    () => Promise<{ default: import('./content-types').ComponentBundle }>
  >
}
