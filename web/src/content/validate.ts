// Validates content/ against docs/content-guide.md. Pure: takes file contents in
// memory, so every rule can be unit-tested without touching the disk. The disk
// wrapper is web/plugins/content-fs.ts, used by the Vite plugin and content-check.
import { parseDocument } from 'yaml'
import type { z } from 'zod'

import { checkBank, CROSS, fitBlueprint, type BankItem } from '../final/draw.ts'
import { bankQuestionId, crossQuestionId } from './ids.ts'
import {
  bankSchema,
  cheatsheetSchema,
  finalSchema,
  componentSchema,
  examSchema,
  labSchema,
  lessonSchema,
  type Bank,
  type Cheatsheet,
  type Component,
  type FinalBlueprint,
  type Exam,
  type Lab,
  type Lesson,
  type Question,
} from './schema.ts'
import { COMPONENT_PREFIXES, PREFIX_ALT, SYLLABUS_ALT, type SyllabusId } from './syllabus-ids.ts'

/** The part of a lesson id after `<componentId>/`: `<nn>-<slug>`. */
const LESSON_SLUG = /^\d{2}-[a-z0-9]+(-[a-z0-9]+)*$/

export interface ContentError {
  /** Path relative to the repository root, e.g. content/de/de6-spark/lessons/05-data-skew.yaml */
  file: string
  /** Dotted field path, e.g. steps[0].check.options[1].why; empty for whole-file errors. */
  field: string
  message: string
}

export interface ComponentContent {
  syllabus: SyllabusId
  component: Component
  /** Lessons that have a file, in the order component.yaml lists them. */
  lessons: Lesson[]
  exam?: Exam
  lab?: Lab
  cheatsheet?: Cheatsheet
  /** Final-test questions from this component (bank.yaml). */
  bank?: Bank
}

/** A syllabus's final test: the blueprint (once it is live) and cross-topic bank. */
export interface FinalContent {
  syllabus: SyllabusId
  blueprint?: FinalBlueprint
  cross?: Bank
}

export interface ValidationResult {
  errors: ContentError[]
  components: ComponentContent[]
  finals: FinalContent[]
}

export interface ValidateInput {
  /** Map of path relative to content/ → file text. Only .yaml files. */
  files: Record<string, string>
  /** Ids registered in web/src/visuals/registry.ts. */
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
  /** Words in a question's prompt (code blocks not counted). */
  quickCheckWords: 35,
  promptWords: 60,
  /** The shortest option is at least this share of the longest one… */
  optionLengthRatio: 0.8,
  /** …unless they differ by no more than this many characters (short options). */
  optionLengthSlack: 6,
  checkLevels: [3, 5],
  examPerLevel: 3,
  caseQuestions: [3, 4],
} as const

const PART_ORDER = ['learn', 'see', 'check', 'recap'] as const
const PDF_URL = /\b(?:https?:\/\/|www\.)\S+?\.pdf\b/i
// A Markdown table's delimiter row (|---|---|), outside code fences. The lesson renderer
// allows no tables (they do not fit 360 px), so table syntax would show as raw pipes.
const TABLE_ROW = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/m
const FENCE = /^\s*```[\s\S]*?^\s*```/gm
const INLINE_CODE = /`[^`\n]*`/g
// Fields the app renders as Markdown (lesson bodies, questions, lab purposes, card items).
// Inline fields drop the paragraph element, so a blank line would run two paragraphs together.
const BLOCK_MD = new Set(['body', 'purpose'])
const INLINE_MD = new Set(['prompt', 'text', 'why', 'hint', 'items'])

/**
 * Markdown the lesson renderer cannot show (components/Markdown.tsx allows p, strong, em,
 * code, pre, ul, ol, li, a and br): it would reach learners as raw marks or vanish. One
 * message per problem, worded for the writer.
 */
export function unrenderedMarkdown(value: string, inline: boolean): string[] {
  const text = value.replace(FENCE, '').replace(INLINE_CODE, '')
  const out: string[] = []
  if (TABLE_ROW.test(text))
    out.push('has a Markdown table, which lessons do not render; use a list instead')
  if (/^ {0,3}#{1,6}\s/m.test(text))
    out.push('has a Markdown heading, which lessons do not render; use **bold** text or a new step')
  if (/!\[[^\]]*\]\(/.test(text))
    out.push('has a Markdown image, which lessons do not render; use a diagram or visual id')
  if (/^ {0,3}>\s/m.test(text))
    out.push('has a block quote, which lessons do not render; write it as a plain paragraph')
  if (/^ {0,3}([-*_])(?: *\1){2,} *$/m.test(text))
    out.push('has a horizontal rule, which lessons do not render; start a new step instead')
  if ((text.match(/\*\*/g) ?? []).length % 2 === 1)
    out.push('has an unclosed ** (bold), which would show as raw asterisks')
  if (inline && /\n[ \t]*\n/.test(text))
    out.push(
      'has a blank line in an inline field, which runs the paragraphs together; keep it to one paragraph',
    )
  return out
}
const PATH_RE = new RegExp(
  `^(${SYLLABUS_ALT})/([a-z0-9-]+)/(component|exam|lab|cheatsheet|bank|lessons/(\\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*))\\.yaml$`,
)
const SYLLABUS_PATH_RE = new RegExp(`^(${SYLLABUS_ALT})/(final|bank-cross)\\.yaml$`)
const COMPONENT_ID_RE = new RegExp(`^(${PREFIX_ALT})\\d+-[a-z0-9]+(?:-[a-z0-9]+)*$`)

type Kind = 'component' | 'exam' | 'lab' | 'cheatsheet' | 'bank' | 'lesson' | 'final' | 'cross'

interface ParsedPath {
  syllabus: SyllabusId
  componentId: string
  kind: Kind
  lessonSlug?: string
}

function parsePath(rel: string): ParsedPath | undefined {
  const top = SYLLABUS_PATH_RE.exec(rel)
  if (top) {
    const [, syllabus, what] = top
    return {
      syllabus: syllabus as SyllabusId,
      componentId: '',
      kind: what === 'final' ? 'final' : 'cross',
    }
  }
  const m = PATH_RE.exec(rel)
  if (!m) return undefined
  const [, syllabus, componentId, what, lessonSlug] = m
  const kind: Kind = lessonSlug ? 'lesson' : (what as Kind)
  return { syllabus: syllabus as SyllabusId, componentId: componentId ?? '', kind, lessonSlug }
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

/** Markdown as the learner reads it: no code fences, markers or link targets. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

const wordCount = (markdown: string) => plainText(markdown).split(' ').filter(Boolean).length

const GIVEAWAYS = /\b(all|none|both|neither) of (the )?(above|these|them)\b/i

/**
 * Rules every question shares, wherever it appears. `maxWords` limits the prompt:
 * questions are short real cases, readable on a phone.
 */
function checkQuestion(
  q: Question,
  file: string,
  field: string,
  maxWords: number = LIMITS.promptWords,
): ContentError[] {
  const errors: ContentError[] = []
  const words = wordCount(q.prompt)
  if (words > maxWords) {
    errors.push({
      file,
      field: `${field}.prompt`,
      message: `prompt has ${words} words; keep it to ${maxWords} (code blocks do not count)`,
    })
  }
  // The right answer must not stand out by its length.
  const lengths = q.options.map((o) => plainText(o.text).length)
  const longest = Math.max(...lengths)
  const shortest = Math.min(...lengths)
  if (
    shortest < longest * LIMITS.optionLengthRatio &&
    longest - shortest > LIMITS.optionLengthSlack
  ) {
    errors.push({
      file,
      field: `${field}.options`,
      message: `options differ too much in length (${lengths.join(', ')} characters); the shortest must be at least ${LIMITS.optionLengthRatio * 100}% of the longest`,
    })
  }
  q.options.forEach((o, i) => {
    if (GIVEAWAYS.test(plainText(o.text))) {
      errors.push({
        file,
        field: `${field}.options[${i}].text`,
        message: `"${plainText(o.text)}": no "all/none of the above"-style options`,
      })
    }
  })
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
        errors.push(...checkQuestion(step.check, file, `${at}.check`, LIMITS.quickCheckWords))
        if (!count(LIMITS.quickCheckLevels, step.check.level)) {
          add(
            `${at}.check.level`,
            `quick check must be level ${rangeText(LIMITS.quickCheckLevels)}, found ${step.check.level}`,
          )
        }
        if (step.diagram && !visualIds.has(step.diagram)) {
          add(`${at}.diagram`, `diagram "${step.diagram}" is not in web/src/visuals/registry.ts`)
        }
        break
      }
      case 'see': {
        if (!visualIds.has(step.visual)) {
          add(`${at}.visual`, `visual "${step.visual}" is not in web/src/visuals/registry.ts`)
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
        errors.push(...checkOrder(step.questions, file, `${at}.questions`))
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

/** Questions go from easy to challenging: levels never go down. */
function checkOrder(questions: readonly Question[], file: string, field: string): ContentError[] {
  const i = questions.findIndex((q, k) => k > 0 && q.level < (questions[k - 1]?.level ?? 0))
  if (i < 0) return []
  return [
    {
      file,
      field: `${field}[${i}].level`,
      message: `level ${questions[i]?.level} comes after level ${questions[i - 1]?.level}; order questions from easy to challenging`,
    },
  ]
}

function checkExam(exam: Exam, file: string): ContentError[] {
  const errors: ContentError[] = []
  errors.push(...checkOrder(exam.questions, file, 'questions'))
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

/** Bank rules (content guide § 3.5): every question rule, unique ids, whole cases. */
function checkBankFile(bank: Bank, file: string): ContentError[] {
  const errors: ContentError[] = []
  const add = (field: string, message: string) => errors.push({ file, field, message })
  const keys = new Map<string, number>()
  bank.questions.forEach((q, i) => {
    errors.push(...checkQuestion(q, file, `questions[${i}]`))
    const first = keys.get(q.id)
    if (first !== undefined)
      add(`questions[${i}].id`, `duplicate id "${q.id}" (also questions[${first}])`)
    else keys.set(q.id, i)
  })
  const cases = new Map<string, number>()
  ;(bank.cases ?? []).forEach((c, i) => {
    if (cases.has(c.id)) add(`cases[${i}].id`, `duplicate case id "${c.id}"`)
    cases.set(c.id, i)
  })
  bank.questions.forEach((q, i) => {
    if (q.case && !cases.has(q.case))
      add(`questions[${i}].case`, `case "${q.case}" is not in cases`)
  })
  for (const [id, i] of cases) {
    const members = bank.questions.flatMap((q, k) => (q.case === id ? [k] : []))
    if (!count(LIMITS.caseQuestions, members.length)) {
      add(
        `cases[${i}]`,
        `case "${id}" needs ${rangeText(LIMITS.caseQuestions)} questions, found ${members.length}`,
      )
    }
    const levels = members.map((k) => bank.questions[k]?.level ?? 0)
    const down = levels.findIndex((l, k) => k > 0 && l < (levels[k - 1] ?? 0))
    if (down > 0) {
      add(
        `questions[${members[down]}].level`,
        `case "${id}": level ${levels[down]} comes after level ${levels[down - 1]}; order a case from easy to challenging`,
      )
    }
  }
  return errors
}

/** Lesson and exam prompts as plain text, to catch bank questions that copy them. */
function promptsOf(c: { lessons: Lesson[]; exam?: Exam }): Set<string> {
  const norm = (p: string) => plainText(p).toLowerCase()
  const out = new Set<string>()
  for (const l of c.lessons) {
    for (const step of l.steps) {
      if (step.part === 'learn') out.add(norm(step.check.prompt))
      if (step.part === 'check') for (const q of step.questions) out.add(norm(q.prompt))
    }
  }
  for (const q of c.exam?.questions ?? []) out.add(norm(q.prompt))
  return out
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
        message: `unexpected file; expected <${SYLLABUS_ALT}>/{final,bank-cross}.yaml, <${SYLLABUS_ALT}>/<componentId>/{component,exam,lab,cheatsheet,bank}.yaml or lessons/<nn>-<slug>.yaml`,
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
      const key =
        field
          .replace(/\[\d+\]$/, '')
          .split('.')
          .pop() ?? ''
      if (BLOCK_MD.has(key) || INLINE_MD.has(key))
        for (const message of unrenderedMarkdown(value, INLINE_MD.has(key)))
          errors.push({ file, field, message })
    }
    docs.push({ rel, file, where, data })
  }

  // 2. Schemas and per-file rules.
  const byComponent = new Map<string, ComponentContent & { file?: string; bankFile?: string }>()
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

  const finalsBySyllabus = new Map<SyllabusId, FinalContent & { file?: string }>()
  const finalEntry = (syllabus: SyllabusId) => {
    let f = finalsBySyllabus.get(syllabus)
    if (!f) {
      f = { syllabus }
      finalsBySyllabus.set(syllabus, f)
    }
    return f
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
          !new RegExp(`^${COMPONENT_PREFIXES[where.syllabus]}\\d`).test(c.id)
        ) {
          errors.push({
            file,
            field: 'id',
            message: `id "${c.id}" is not a ${where.syllabus} component id`,
          })
        }
        claim(c.id, file, 'id')
        const listed = new Set<string>()
        const shared = new Set((c.shared ?? []).map((x) => x.lesson))
        c.lessons.forEach((id, i) => {
          if (listed.has(id)) {
            errors.push({
              file,
              field: `lessons[${i}]`,
              message: `duplicate id "${id}" (also in ${file})`,
            })
          }
          listed.add(id)
          if (shared.has(id)) return
          if (!id.startsWith(`${c.id}/`) || !LESSON_SLUG.test(id.slice(c.id.length + 1))) {
            errors.push({
              file,
              field: `lessons[${i}]`,
              message: `lesson id "${id}" must look like ${c.id}/<nn>-<slug>, or be listed in shared`,
            })
          }
        })
        ;(c.shared ?? []).forEach((x, i) => {
          if (x.lesson.startsWith(`${c.id}/`))
            errors.push({
              file,
              field: `shared[${i}].lesson`,
              message: `"${x.lesson}" is this component's own lesson; shared lessons come from other components`,
            })
          if (!listed.has(x.lesson))
            errors.push({
              file,
              field: `shared[${i}].lesson`,
              message: `"${x.lesson}" is shared but not listed in lessons`,
            })
        })
        if (c.outline) {
          // The outline describes exactly the component's own lessons, in the same order.
          const outlined = c.outline.map((o) => o.id)
          const own = c.lessons.filter((id) => !shared.has(id))
          if (outlined.join('\n') !== own.join('\n')) {
            errors.push({
              file,
              field: 'outline',
              message: `outline ids (${outlined.join(', ')}) must match the component's own lessons, in the same order`,
            })
          }
        }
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
        else {
          // Content guide § 4: the first step pins the tool version the learner runs.
          if (!r.data.steps[0]?.command.includes(r.data.image)) {
            errors.push({
              file,
              field: 'steps[0].command',
              message: `the first step must use the lab image "${r.data.image}" so the learner pins the same version`,
            })
          }
          entry(where).lab = r.data
        }
        break
      }
      case 'cheatsheet': {
        const r = cheatsheetSchema.safeParse(data)
        if (!r.success) errors.push(...zodErrors(file, r.error))
        else entry(where).cheatsheet = r.data
        break
      }
      case 'bank': {
        const r = bankSchema.safeParse(data)
        if (!r.success) errors.push(...zodErrors(file, r.error))
        else {
          errors.push(...checkBankFile(r.data, file))
          Object.assign(entry(where), { bank: r.data, bankFile: file })
        }
        break
      }
      case 'cross': {
        const r = bankSchema.safeParse(data)
        if (!r.success) errors.push(...zodErrors(file, r.error))
        else {
          errors.push(...checkBankFile(r.data, file))
          finalEntry(where.syllabus).cross = r.data
        }
        break
      }
      case 'final': {
        const r = finalSchema.safeParse(data)
        if (!r.success) {
          errors.push(...zodErrors(file, r.error))
          break
        }
        const f = r.data
        const sum = f.levels.reduce((a, b) => a + b, 0)
        if (sum !== f.questions)
          errors.push({
            file,
            field: 'levels',
            message: `levels add up to ${sum}, not the ${f.questions} questions per attempt`,
          })
        if (f.quotas) {
          const quotaSum = Object.values(f.quotas).reduce((a, b) => a + b, 0)
          if (quotaSum + f.cross !== f.questions)
            errors.push({
              file,
              field: 'quotas',
              message: `quotas add up to ${quotaSum}; with ${f.cross} cross-topic questions they must make ${f.questions}`,
            })
        }
        if (f.cross > f.questions)
          errors.push({
            file,
            field: 'cross',
            message: 'more cross-topic questions than questions',
          })
        Object.assign(finalEntry(where.syllabus), { blueprint: f, file })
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

  // A shared lesson must exist as a lesson file of its own component.
  const lessonIds = new Set(lessonFiles.map((l) => l.lesson.id))
  for (const e of byComponent.values()) {
    if (!e.component || !e.file) continue
    ;(e.component.shared ?? []).forEach((x, i) => {
      if (!lessonIds.has(x.lesson))
        errors.push({
          file: e.file as string,
          field: `shared[${i}].lesson`,
          message: `shared lesson "${x.lesson}" does not exist`,
        })
    })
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
      ...(e.bank && { bank: e.bank }),
    })
  }
  components.sort((a, b) => a.component.order - b.component.order)

  // Bank questions are new, never copies of the component's lesson or exam questions.
  for (const e of byComponent.values()) {
    if (!e.bank || !e.bankFile || !e.component) continue
    const files = new Map(lessonFiles.map((l) => [l.lesson.id, l.lesson]))
    const prompts = promptsOf({
      lessons: e.component.lessons.flatMap((id) => files.get(id) ?? []),
      ...(e.exam && { exam: e.exam }),
    })
    e.bank.questions.forEach((q, i) => {
      if (prompts.has(plainText(q.prompt).toLowerCase()))
        errors.push({
          file: e.bankFile as string,
          field: `questions[${i}].prompt`,
          message: 'copies a lesson or exam question; bank questions must be new',
        })
    })
  }

  // A live final test (final.yaml exists) with a full bank must fill three attempts
  // without repeats. While the bank is still growing the test runs at the size the bank
  // can fill (fitBlueprint), and one attempt of that size must be drawable.
  const finals: FinalContent[] = []
  for (const f of finalsBySyllabus.values()) {
    if (f.blueprint?.quotas && f.file) {
      const ids = new Set(
        components.filter((c) => c.syllabus === f.syllabus).map((c) => c.component.id),
      )
      for (const id of Object.keys(f.blueprint.quotas))
        if (!ids.has(id))
          errors.push({
            file: f.file,
            field: `quotas.${id}`,
            message: `"${id}" is not a component of ${f.syllabus}`,
          })
      for (const id of ids)
        if (!(id in f.blueprint.quotas))
          errors.push({ file: f.file, field: 'quotas', message: `no quota for "${id}"` })
    }
    if (f.blueprint && f.file) {
      const items = bankItems(f.syllabus, components, f.cross)
      const fitted = fitBlueprint(f.blueprint, items)
      const report =
        fitted === f.blueprint ? checkBank(f.blueprint, items) : checkBank(fitted, items, 1)
      for (const message of report.problems) errors.push({ file: f.file, field: '', message })
    }
    finals.push({
      syllabus: f.syllabus,
      ...(f.blueprint && { blueprint: f.blueprint }),
      ...(f.cross && { cross: f.cross }),
    })
  }

  return { errors, components, finals }
}

/** A syllabus's bank as the draw sees it: ids, groups, levels and cases. */
export function bankItems(
  syllabus: SyllabusId,
  components: readonly ComponentContent[],
  cross: Bank | undefined,
): BankItem[] {
  const items: BankItem[] = []
  for (const c of components) {
    if (c.syllabus !== syllabus) continue
    for (const q of c.bank?.questions ?? []) {
      items.push({
        id: bankQuestionId(c.component.id, q.id),
        group: c.component.id,
        level: q.level,
        ...(q.case && { caseId: q.case }),
      })
    }
  }
  for (const q of cross?.questions ?? []) {
    items.push({
      id: crossQuestionId(syllabus, q.id),
      group: CROSS,
      level: q.level,
      ...(q.case && { caseId: q.case }),
    })
  }
  return items
}

export function formatError(e: ContentError): string {
  return e.field ? `${e.file}: ${e.field}: ${e.message}` : `${e.file}: ${e.message}`
}
