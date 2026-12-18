// What `virtual:final/<syllabus>` exports: everything a final test needs, in one chunk
// that loads only on the final-test pages and when reviewing a final-test question.
import type { Case, FinalBlueprint, Question } from '../content/schema.ts'
import type { SyllabusId } from '../content/syllabus-ids.ts'

export interface FinalQuestion {
  /** Full id: <componentId>/bank#<key> or <syllabus>/cross#<key>. */
  id: string
  /** Component the question tests; undefined for cross-topic questions. */
  componentId?: string
  level: number
  /** Key of its case study in `cases` (<group>/<caseId>), if any. */
  caseKey?: string
  question: Question
}

export interface FinalBundle {
  syllabus: SyllabusId
  /** Absent until the syllabus's final.yaml exists: the test is "coming soon". */
  blueprint?: FinalBlueprint
  questions: FinalQuestion[]
  cases: Record<string, Case>
}

/** Small summary in virtual:content, for links and the "coming soon" state. */
export interface FinalSummary {
  syllabus: SyllabusId
  live: boolean
  bankSize: number
}
