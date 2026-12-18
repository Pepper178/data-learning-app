// Validates content/ at build and dev time and exposes it as virtual modules:
//   virtual:content              index: components and lesson summaries (small)
//   virtual:content/<component>  full lessons, exam, lab, cheat sheet (code-split)
//   virtual:final/<syllabus>     final-test blueprint and bank (code-split)
// Any content error fails the build (and shows the overlay in dev).
import type { Plugin, ViteDevServer } from 'vite'

import type { Bank } from '../src/content/schema.ts'
import {
  bankQuestionId,
  crossQuestionId,
  examQuestionId,
  lessonQuestionIds,
} from '../src/content/ids.ts'
import { formatError, type ValidationResult } from '../src/content/validate.ts'
import { CROSS } from '../src/final/draw.ts'
import type { FinalBundle, FinalQuestion, FinalSummary } from '../src/final/types.ts'
import { CONTENT_DIR, loadContent, VISUALS_DIR } from './content-fs.ts'
import { isSyllabusId, SYLLABUS_IDS, type SyllabusId } from '../src/content/syllabus-ids.ts'

const INDEX_ID = 'virtual:content'
const COMPONENT_PREFIX = 'virtual:content/'
const RESOLVED = '\0virtual:content'
const FINAL_PREFIX = 'virtual:final/'
const RESOLVED_FINAL = '\0virtual:final/'
const SYLLABI = SYLLABUS_IDS

/**
 * A value as a JavaScript literal for generated module code. JSON.stringify alone leaves
 * `<`, `>`, `/` and the line separators U+2028/U+2029 as they are; escaping them keeps the
 * output safe wherever the code ends up, even though the values here come from our own
 * validated content.
 */
export function jsLiteral(value: unknown): string {
  return JSON.stringify(value).replace(/[<>/\u2028\u2029]/g, (c) => {
    return `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`
  })
}

/** One syllabus's final test as the app needs it. */
export function finalBundle(result: ValidationResult, syllabus: SyllabusId): FinalBundle {
  const questions: FinalQuestion[] = []
  const cases: FinalBundle['cases'] = {}
  const add = (bank: Bank, group: string, idOf: (key: string) => string, componentId?: string) => {
    for (const c of bank.cases ?? []) cases[`${group}/${c.id}`] = c
    for (const { id, case: caseId, ...question } of bank.questions) {
      questions.push({
        id: idOf(id),
        ...(componentId && { componentId }),
        level: question.level,
        ...(caseId && { caseKey: `${group}/${caseId}` }),
        question,
      })
    }
  }
  for (const c of result.components) {
    if (c.syllabus !== syllabus || !c.bank) continue
    const id = c.component.id
    add(c.bank, id, (key) => bankQuestionId(id, key), id)
  }
  const final = result.finals.find((f) => f.syllabus === syllabus)
  if (final?.cross) add(final.cross, CROSS, (key) => crossQuestionId(syllabus, key))
  return { syllabus, ...(final?.blueprint && { blueprint: final.blueprint }), questions, cases }
}

export function contentPlugin(): Plugin {
  let server: ViteDevServer | undefined

  const load = () => {
    const result = loadContent()
    if (result.errors.length > 0) {
      throw new Error(
        `Content has ${result.errors.length} error(s):\n` +
          result.errors.map((e) => `  ${formatError(e)}`).join('\n'),
      )
    }
    return result
  }

  return {
    name: 'learning-content',
    resolveId(id) {
      if (id === INDEX_ID || id.startsWith(COMPONENT_PREFIX) || id.startsWith(FINAL_PREFIX))
        return '\0' + id
      return undefined
    },
    load(id) {
      if (id.startsWith(RESOLVED_FINAL)) {
        const syllabus = id.slice(RESOLVED_FINAL.length)
        if (!isSyllabusId(syllabus)) this.error(`Unknown syllabus "${syllabus}"`)
        return `export default ${jsLiteral(finalBundle(load(), syllabus))};\n`
      }
      if (!id.startsWith(RESOLVED)) return undefined
      const result = load()
      const { components } = result

      if (id === RESOLVED) {
        const index = components.map((c) => ({
          syllabus: c.syllabus,
          id: c.component.id,
          title: c.component.title,
          order: c.component.order,
          source: c.component.source,
          summary: c.component.summary,
          lessonIds: c.component.lessons,
          shared: Object.fromEntries((c.component.shared ?? []).map((x) => [x.lesson, x.note])),
          planned: Object.fromEntries((c.component.outline ?? []).map((o) => [o.id, o.title])),
          lessons: c.lessons.map((l) => ({
            id: l.id,
            title: l.title,
            minutes: l.minutes,
            questionIds: lessonQuestionIds(l),
          })),
          examQuestionIds: (c.exam?.questions ?? []).map((_, i) =>
            examQuestionId(c.component.id, i),
          ),
          hasExam: !!c.exam,
          hasLab: !!c.lab,
          hasPractice: !!c.component.practice,
          hasCheatsheet: !!c.cheatsheet,
        }))
        const loaders = components
          .map(
            (c) =>
              `  ${jsLiteral(c.component.id)}: () => import(${jsLiteral(COMPONENT_PREFIX + c.component.id)}),`,
          )
          .join('\n')
        const finals: FinalSummary[] = SYLLABI.map((syllabus) => {
          const bundle = finalBundle(result, syllabus)
          return { syllabus, live: !!bundle.blueprint, bankSize: bundle.questions.length }
        })
        const finalLoaders = SYLLABI.map(
          (s) => `  ${s}: () => import(${jsLiteral(FINAL_PREFIX + s)}),`,
        ).join('\n')
        return (
          `export const contentIndex = ${jsLiteral(index)};\n` +
          `export const loadComponentContent = {\n${loaders}\n};\n` +
          `export const finalIndex = ${jsLiteral(finals)};\n` +
          `export const loadFinal = {\n${finalLoaders}\n};\n`
        )
      }

      const componentId = id.slice(RESOLVED.length + 1)
      const found = components.find((c) => c.component.id === componentId)
      if (!found) this.error(`Unknown content component "${componentId}"`)
      const { lessons, exam, lab, cheatsheet } = found
      const { practice } = found.component
      return `export default ${jsLiteral({ lessons, exam, lab, cheatsheet, practice })};\n`
    },
    configureServer(s) {
      server = s
      s.watcher.add([CONTENT_DIR, VISUALS_DIR])
      const reload = (file: string) => {
        if (!file.startsWith(CONTENT_DIR) && !file.startsWith(VISUALS_DIR)) return
        for (const mod of server?.moduleGraph.idToModuleMap.values() ?? []) {
          if (mod.id?.startsWith(RESOLVED) || mod.id?.startsWith(RESOLVED_FINAL))
            server?.moduleGraph.invalidateModule(mod)
        }
        server?.ws.send({ type: 'full-reload' })
      }
      s.watcher.on('add', reload)
      s.watcher.on('change', reload)
      s.watcher.on('unlink', reload)
    },
  }
}
