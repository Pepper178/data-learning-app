// Shapes of the YAML files in content/, exactly as in docs/content-guide.md § 8.
// Objects are strict: unknown fields are errors, so typos never pass silently.
// Cross-field rules (counts, ladders, ids vs paths) live in validate.ts.
import { z } from 'zod'

const text = (max: number) => z.string().trim().min(1).max(max)

/** Ids of visuals and diagrams: lowercase words joined by hyphens. */
export const visualId = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'must be kebab-case')

export const optionSchema = z.strictObject({
  text: text(300),
  correct: z.boolean(),
  why: text(600),
})

export const questionSchema = z.strictObject({
  level: z.number().int().min(1).max(5),
  type: z.enum(['single', 'multi']),
  prompt: text(600),
  hint: text(300),
  options: z.array(optionSchema).min(1).max(10),
})

export const learnStepSchema = z.strictObject({
  part: z.literal('learn'),
  title: text(120),
  body: text(4000),
  diagram: visualId.optional(),
  check: questionSchema,
})

export const seeStepSchema = z.strictObject({
  part: z.literal('see'),
  title: text(120),
  body: text(1000),
  visual: visualId,
})

export const checkStepSchema = z.strictObject({
  part: z.literal('check'),
  questions: z.array(questionSchema).min(1).max(10),
})

export const cardSchema = z.strictObject({
  title: text(80),
  items: z.array(text(200)).min(1).max(10),
})

export const recapStepSchema = z.strictObject({
  part: z.literal('recap'),
  cards: z.array(cardSchema).min(1).max(10),
})

export const stepSchema = z.discriminatedUnion('part', [
  learnStepSchema,
  seeStepSchema,
  checkStepSchema,
  recapStepSchema,
])

export const lessonSchema = z.strictObject({
  id: text(120),
  title: text(120),
  minutes: z.number().int().min(1).max(60),
  source: z.strictObject({
    id: text(60),
    sections: z.array(text(60)).min(1).max(10),
  }),
  steps: z.array(stepSchema).min(1).max(20),
})

export const componentSchema = z.strictObject({
  id: text(60),
  title: text(120),
  order: z.number().int().min(1).max(99),
  source: text(60),
  summary: text(600),
  lessons: z.array(text(120)).max(20),
})

export const examSchema = z.strictObject({
  questions: z.array(questionSchema).min(1).max(50),
})

export const labStepSchema = z.strictObject({
  title: text(120),
  purpose: text(300),
  command: text(4000),
  expected: text(8000),
})

export const labSchema = z.strictObject({
  steps: z.array(labStepSchema).min(1).max(30),
})

export const cheatsheetSchema = z.strictObject({
  cards: z.array(cardSchema).min(1).max(20),
})

export type Option = z.infer<typeof optionSchema>
export type Question = z.infer<typeof questionSchema>
export type LearnStep = z.infer<typeof learnStepSchema>
export type SeeStep = z.infer<typeof seeStepSchema>
export type CheckStep = z.infer<typeof checkStepSchema>
export type RecapStep = z.infer<typeof recapStepSchema>
export type Step = z.infer<typeof stepSchema>
export type Card = z.infer<typeof cardSchema>
export type Lesson = z.infer<typeof lessonSchema>
export type Component = z.infer<typeof componentSchema>
export type Exam = z.infer<typeof examSchema>
export type Lab = z.infer<typeof labSchema>
export type Cheatsheet = z.infer<typeof cheatsheetSchema>
