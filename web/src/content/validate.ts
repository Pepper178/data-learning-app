// Validates content/ against docs/content-guide.md. Pure: takes file contents in
// memory, so every rule can be unit-tested without touching the disk. The disk
// wrapper is web/plugins/content-fs.ts, used by the Vite plugin and content-check.
import { parseDocument } from 'yaml'
import type { z } from 'zod'

import {
  cheatsheetSchema,
  componentSchema,
  examSchema,
  labSchema,
  lessonSchema,
  type Cheatsheet,
  type Component,
  type Exam,
  type Lab,
  type Lesson,
  type Question,
} from './schema.ts'

export interface ContentError {
  /** Path relative to the repository root, e.g. content/de/de6-spark/lessons/05-data-skew.yaml */
  file: string
  /** Dotted field path, e.g. steps[0].check.options[1].why; empty for whole-file errors. */
  field: string
  message: string
}

export interface ComponentContent {
  syllabus: 'de' | 'ops'
  component: Component
  /** Lessons that have a file, in the order component.yaml lists them. */
  lessons: Lesson[]
  exam?: Exam
  lab?: Lab
  cheatsheet?: Cheatsheet
}

export interface ValidationResult {
  errors: ContentError[]
  components: ComponentContent[]
}

export interface ValidateInput {
  /** Map of path relative to content/ → file text. Only .yaml files. */
  files: Record<string, string>
  /** Ids that have a file in web/src/visuals/ (`<id>.tsx`). */
  visualIds: ReadonlySet<string>
  /** Prefix used in error messages; defaults to "content/". */
  root?: string
}

/** Content guide § 2 and § 3 limits. */
export const LIMITS = {
  learnSteps: [3, 8],
  seeSteps: [1, 3],
  checkSteps: [1, 1],
  recapSteps: [1, 1],
  checkQuestions: [4, 6],
  recapCards: [3, 5],
  options: [3, 5],
  quickCheckLevels: [1, 2],
  checkLevels: [3, 5],
  examPerLevel: 3,
} as const

const PART_ORDER = ['learn', 'see', 'check', 'recap'] as const
const PDF_URL = /\b(?:https?:\/\/|www\.)\S+?\.pdf\b/i
const PATH_RE =
  /^(de|ops)\/([a-z0-9-]+)\/(component|exam|lab|cheatsheet|lessons\/(\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*))\.yaml$/
const COMPONENT_ID_RE = /^(de|op)\d+-[a-z0-9]+(?:-[a-z0-9]+)*$/

type Kind = 'component' | 'exam' | 'lab' | 'cheatsheet' | 'lesson'

interface ParsedPath {
  syllabus: 'de' | 'ops'
  componentId: string
  kind: Kind
  lessonSlug?: string
}

function parsePath(rel: string): ParsedPath | undefined {
  const m = PATH_RE.exec(rel)
  if (!m) return undefined
  const [, syllabus, componentId, what, lessonSlug] = m
  const kind: Kind = lessonSlug ? 'lesson' : (what as Kind)
  return { syllabus: syllabus as 'de' | 'ops', componentId: componentId ?? '', kind, lessonSlug }
}

export function formatField(path: readonly PropertyKey[]): string {
  return path.reduce<string>((acc, key) => {
    if (typeof key === 'number') return `${acc}[${key}]`
    return acc ? `${acc}.${String(key)}` : String(key)
  }, '')
}

function zodErrors(file: string, error: z.ZodError): ContentError[] {
  return error.issues.flatMap((issue): ContentError[] => {
    const field = formatField(issue.path)
    if (issue.code === 'unrecognized_keys') {
      return issue.keys.map((key) => ({
        file,
        field: field ? `${field}.${key}` : key,
        message: `unknown field "${key}"`,
      }))
    }
    if (issue.code === 'invalid_union') {
      return [
        {
          file,
          field: /(^|\.)part$/.test(field) ? field : field ? `${field}.part` : 'part',
          message: `part must be one of ${PART_ORDER.join(', ')}`,
        },
      ]
    }
    if (issue.code === 'invalid_type' && /received undefined/.test(issue.message)) {
      return [{ file, field, message: 'required field is missing' }]
    }
    return [{ file, field, message: issue.message }]
  })
}

function count(range: readonly [number, number], n: number): boolean {
  return n >= range[0] && n <= range[1]
}

function rangeText(range: readonly [number, number]): string {
  return range[0] === range[1] ? `${range[0]}` : `${range[0]}–${range[1]}`
}

/** Rules every question shares, wherever it appears. */
function checkQuestion(q: Question, file: string, field: string): ContentError[] {
  const errors: ContentError[] = []
  const correct = q.options.filter((o) => o.correct).length
  if (!count(LIMITS.options, q.options.length)) {
    errors.push({
      file,
      field: `${field}.options`,
      message: `needs ${rangeText(LIMITS.options)} options, found ${q.options.length}`,
    })
  }
  if (q.type === 'single' && correct !== 1) {
    errors.push({
      file,
      field: `${field}.options`,
      message: `single question needs exactly 1 correct option, found ${correct}`,
    })
  }
  if (q.type === 'multi' && correct < 2) {
    errors.push({
      file,
      field: `${field}.options`,
      message: `multi question needs at least 2 correct options, found ${correct}`,
    })
  }
  return errors
}

function checkLesson(lesson: Lesson, file: string, visualIds: ReadonlySet<string>): ContentError[] {
  const errors: ContentError[] = []
  const add = (field: string, message: string) => errors.push({ file, field, message })

  // Part order: learn → see → check → recap, never going back.
  let highest = 0
  lesson.steps.forEach((step, i) => {
    const rank = PART_ORDER.indexOf(step.part)
    if (rank < highest) {
      add(
        `steps[${i}].part`,
        `part "${step.part}" comes after "${PART_ORDER[highest]}"; order must be learn → see → check → recap`,
      )
    }
    highest = Math.max(highest, rank)
  })

  // Step counts per part.
  const counts = { learn: 0, see: 0, check: 0, recap: 0 }
  for (const step of lesson.steps) counts[step.part]++
  const partLimits = {
    learn: LIMITS.learnSteps,
    see: LIMITS.seeSteps,
    check: LIMITS.checkSteps,
    recap: LIMITS.recapSteps,
  } as const
  for (const part of PART_ORDER) {
    if (!count(partLimits[part], counts[part])) {
      add('steps', `needs ${rangeText(partLimits[part])} ${part} step(s), found ${counts[part]}`)
    }
  }

  lesson.steps.forEach((step, i) => {
    const at = `steps[${i}]`
    switch (step.part) {
      case 'learn': {
        errors.push(...checkQuestion(step.check, file, `${at}.check`))
        if (!count(LIMITS.quickCheckLevels, step.check.level)) {
          add(
            `${at}.check.level`,
            `quick check must be level ${rangeText(LIMITS.quickCheckLevels)}, found ${step.check.level}`,
          )
        }
        if (step.diagram && !visualIds.has(step.diagram)) {
          add(
            `${at}.diagram`,
            `diagram "${step.diagram}" has no file web/src/visuals/${step.diagram}.tsx`,
          )
        }
        break
      }
      case 'see': {
        if (!visualIds.has(step.visual)) {
          add(
            `${at}.visual`,
            `visual "${step.visual}" has no file web/src/visuals/${step.visual}.tsx`,
          )
        }
        break
      }
      case 'check': {
        if (!count(LIMITS.checkQuestions, step.questions.length)) {
          add(
            `${at}.questions`,
            `needs ${rangeText(LIMITS.checkQuestions)} questions, found ${step.questions.length}`,
          )
        }
        step.questions.forEach((q, j) => {
          errors.push(...checkQuestion(q, file, `${at}.questions[${j}]`))
          if (!count(LIMITS.checkLevels, q.level)) {
            add(
              `${at}.questions[${j}].level`,
              `check questions must be level ${rangeText(LIMITS.checkLevels)}, found ${q.level}`,
            )
          }
        })
        for (let level = LIMITS.checkLevels[0]; level <= LIMITS.checkLevels[1]; level++) {
          if (!step.questions.some((q) => q.level === level)) {
            add(`${at}.questions`, `check part is missing a level ${level} question`)
          }
        }
        break
      }
      case 'recap': {
        if (!count(LIMITS.recapCards, step.cards.length)) {
          add(
            `${at}.cards`,
            `needs ${rangeText(LIMITS.recapCards)} cards, found ${step.cards.length}`,
          )
        }
        break
      }
    }
  })

  return errors
}

function checkExam(exam: Exam, file: string): ContentError[] {
  const errors: ContentError[] = []
  exam.questions.forEach((q, i) => errors.push(...checkQuestion(q, file, `questions[${i}]`)))
  for (let level = 1; level <= 5; level++) {
    const n = exam.questions.filter((q) => q.level === level).length
    if (n !== LIMITS.examPerLevel) {
      errors.push({
        file,
        field: 'questions',
        message: `exam needs exactly ${LIMITS.examPerLevel} questions at level ${level}, found ${n}`,
      })
    }
  }
  return errors
}

/** Every string anywhere in the document, with its field path. */
function* strings(value: unknown, path: PropertyKey[] = []): Generator<[string, string]> {
  if (typeof value === 'string') yield [formatField(path), value]
  else if (Array.isArray(value)) {
    for (const [i, v] of value.entries()) yield* strings(v, [...path, i])
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) yield* strings(v, [...path, k])
  }
}

interface Doc {
  rel: string
  file: string
  where: ParsedPath
  data: unknown
}

export function validateContent({
  files,
  visualIds,
  root = 'content/',
}: ValidateInput): ValidationResult {
  const errors: ContentError[] = []
  const docs: Doc[] = []

  // 1. Paths and YAML syntax.
  for (const rel of Object.keys(files).sort()) {
    const file = root + rel
    const where = parsePath(rel)
    if (!where) {
      errors.push({
        file,
        field: '',
        message:
          'unexpected file; expected <de|ops>/<componentId>/{component,exam,lab,cheatsheet}.yaml or lessons/<nn>-<slug>.yaml',
      })
      continue
    }
    const doc = parseDocument(files[rel] ?? '', { prettyErrors: true, uniqueKeys: true })
    if (doc.errors.length > 0) {
      for (const e of doc.errors) errors.push({ file, field: '', message: `YAML: ${e.message}` })
      continue
    }
    const data: unknown = doc.toJS()
    for (const [field, value] of strings(data)) {
      const m = PDF_URL.exec(value)
      if (m)
        errors.push({
          file,
          field,
          message: `links to a PDF (${m[0]}); link the official page instead`,
        })
    }
    docs.push({ rel, file, where, data })
  }

  // 2. Schemas and per-file rules.
  const byComponent = new Map<string, ComponentContent & { file?: string }>()
  const lessonFiles: { file: string; where: ParsedPath; lesson: Lesson }[] = []
  const seenIds = new Map<string, string>()
  const claim = (id: string, file: string, field: string) => {
    const other = seenIds.get(id)
    if (other) errors.push({ file, field, message: `duplicate id "${id}" (also in ${other})` })
    else seenIds.set(id, file)
  }
  const entry = (where: ParsedPath) => {
    let e = byComponent.get(where.componentId)
    if (!e) {
      e = { syllabus: where.syllabus, component: undefined as unknown as Component, lessons: [] }
      byComponent.set(where.componentId, e)
    }
    return e
  }

  for (const { file, where, data } of docs) {
    switch (where.kind) {
      case 'component': {
        const r = componentSchema.safeParse(data)
        if (!r.success) {
          errors.push(...zodErrors(file, r.error))
          entry(where).file = file
          break
        }
        const c = r.data
        if (c.id !== where.componentId) {
          errors.push({
            file,
            field: 'id',
            message: `id "${c.id}" does not match its path (expected "${where.componentId}")`,
          })
        }
        if (
          !COMPONENT_ID_RE.test(c.id) ||
          !c.id.startsWith(where.syllabus === 'de' ? 'de' : 'op')
        ) {
          errors.push({
            file,
            field: 'id',
            message: `id "${c.id}" is not a ${where.syllabus} component id`,
          })
        }
        claim(c.id, file, 'id')
        const listed = new Set<string>()
        c.lessons.forEach((id, i) => {
          if (listed.has(id)) {
            errors.push({
              file,
              field: `lessons[${i}]`,
              message: `duplicate id "${id}" (also in ${file})`,
            })
          }
          listed.add(id)
          if (!new RegExp(`^${c.id}/\\d{2}-[a-z0-9]+(-[a-z0-9]+)*$`).test(id)) {
            errors.push({
              file,
              field: `lessons[${i}]`,
              message: `lesson id "${id}" must look like ${c.id}/<nn>-<slug>`,
            })
          }
        })
        Object.assign(entry(where), { component: c, file })
        break
      }
      case 'lesson': {
        entry(where)
        const r = lessonSchema.safeParse(data)
        if (!r.success) {
          errors.push(...zodErrors(file, r.error))
          break
        }
        const expected = `${where.componentId}/${where.lessonSlug}`
        if (r.data.id !== expected) {
          errors.push({
            file,
            field: 'id',
            message: `id "${r.data.id}" does not match its path (expected "${expected}")`,
          })
        }
        claim(r.data.id, file, 'id')
        errors.push(...checkLesson(r.data, file, visualIds))
        lessonFiles.push({ file, where, lesson: r.data })
        break
      }
      case 'exam': {
        const r = examSchema.safeParse(data)
        if (!r.success) errors.push(...zodErrors(file, r.error))
        else {
          errors.push(...checkExam(r.data, file))
          entry(where).exam = r.data
        }
        break
      }
      case 'lab': {
        const r = labSchema.safeParse(data)
        if (!r.success) errors.push(...zodErrors(file, r.error))
        else entry(where).lab = r.data
        break
      }
      case 'cheatsheet': {
        const r = cheatsheetSchema.safeParse(data)
        if (!r.success) errors.push(...zodErrors(file, r.error))
        else entry(where).cheatsheet = r.data
        break
      }
    }
  }

  // 3. Cross-file rules: every component dir has a valid component.yaml, and
  //    every lesson file is listed in it.
  for (const [componentId, e] of byComponent) {
    if (!e.file) {
      errors.push({
        file: `${root}${e.syllabus}/${componentId}/component.yaml`,
        field: '',
        message: 'required file is missing',
      })
    }
  }
  for (const { file, where, lesson } of lessonFiles) {
    const e = byComponent.get(where.componentId)
    if (!e?.component) continue
    if (!e.component.lessons.includes(lesson.id)) {
      errors.push({
        file,
        field: 'id',
        message: `lesson "${lesson.id}" is not listed in component.yaml lessons`,
      })
    }
  }

  const components: ComponentContent[] = []
  for (const e of byComponent.values()) {
    if (!e.component) continue
    const files = new Map(lessonFiles.map((l) => [l.lesson.id, l.lesson]))
    const lessons = e.component.lessons.flatMap((id) => files.get(id) ?? [])
    components.push({
      syllabus: e.syllabus,
      component: e.component,
      lessons,
      ...(e.exam && { exam: e.exam }),
      ...(e.lab && { lab: e.lab }),
      ...(e.cheatsheet && { cheatsheet: e.cheatsheet }),
    })
  }
  components.sort((a, b) => a.component.order - b.component.order)

  return { errors, components }
}

export function formatError(e: ContentError): string {
  return e.field ? `${e.file}: ${e.field}: ${e.message}` : `${e.file}: ${e.message}`
}
