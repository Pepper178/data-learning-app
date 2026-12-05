import type { Cheatsheet, Exam, Lab, Lesson } from './schema'

/** What `virtual:content/<componentId>` exports. */
export interface ComponentBundle {
  lessons: Lesson[]
  exam?: Exam
  lab?: Lab
  cheatsheet?: Cheatsheet
}
