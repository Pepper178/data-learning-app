import type { Cheatsheet, Exam, Lab, Lesson, Practice } from './schema'

/** What `virtual:content/<componentId>` exports. */
export interface ComponentBundle {
  lessons: Lesson[]
  exam?: Exam
  lab?: Lab
  cheatsheet?: Cheatsheet
  /** Where to practise instead of a self-lab (dbx components). */
  practice?: Practice
}
