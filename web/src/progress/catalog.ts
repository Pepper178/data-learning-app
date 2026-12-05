// What the progress rules need to know about the content: which questions belong
// to which lesson, and which lessons and exam questions a component has.

export interface Catalog {
  /** Question ids of a lesson, quick checks first; undefined for unknown lessons. */
  lessonQuestions(lessonId: string): readonly string[] | undefined
  /** Lesson ids that exist for a component, in order. */
  lessonsOf(componentId: string): readonly string[]
  examQuestions(componentId: string): readonly string[]
  /** Whether a question id exists in the content (saved ids can outlive edits). */
  has(questionId: string): boolean
}

export interface CatalogSource {
  id: string
  lessons: readonly { id: string; questionIds: readonly string[] }[]
  examQuestionIds: readonly string[]
}

export function buildCatalog(index: readonly CatalogSource[]): Catalog {
  const lessons = new Map<string, readonly string[]>()
  const byComponent = new Map<string, readonly string[]>()
  const exams = new Map<string, readonly string[]>()
  const all = new Set<string>()
  for (const c of index) {
    for (const l of c.lessons) lessons.set(l.id, l.questionIds)
    byComponent.set(
      c.id,
      c.lessons.map((l) => l.id),
    )
    exams.set(c.id, c.examQuestionIds)
    for (const l of c.lessons) for (const q of l.questionIds) all.add(q)
    for (const q of c.examQuestionIds) all.add(q)
  }
  return {
    lessonQuestions: (id) => lessons.get(id),
    lessonsOf: (id) => byComponent.get(id) ?? [],
    examQuestions: (id) => exams.get(id) ?? [],
    has: (q) => all.has(q),
  }
}
