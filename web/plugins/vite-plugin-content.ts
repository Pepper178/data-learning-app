// Validates content/ at build and dev time and exposes it as virtual modules:
//   virtual:content              index: components and lesson summaries (small)
//   virtual:content/<component>  full lessons, exam, lab, cheat sheet (code-split)
// Any content error fails the build (and shows the overlay in dev).
import type { Plugin, ViteDevServer } from 'vite'

import { examQuestionId, lessonQuestionIds } from '../src/content/ids.ts'
import { formatError } from '../src/content/validate.ts'
import { CONTENT_DIR, loadContent, VISUALS_DIR } from './content-fs.ts'

const INDEX_ID = 'virtual:content'
const COMPONENT_PREFIX = 'virtual:content/'
const RESOLVED = '\0virtual:content'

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
      if (id === INDEX_ID || id.startsWith(COMPONENT_PREFIX)) return '\0' + id
      return undefined
    },
    load(id) {
      if (!id.startsWith(RESOLVED)) return undefined
      const { components } = load()

      if (id === RESOLVED) {
        const index = components.map((c) => ({
          syllabus: c.syllabus,
          id: c.component.id,
          title: c.component.title,
          order: c.component.order,
          source: c.component.source,
          summary: c.component.summary,
          lessonIds: c.component.lessons,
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
          hasCheatsheet: !!c.cheatsheet,
        }))
        const loaders = components
          .map(
            (c) =>
              `  ${JSON.stringify(c.component.id)}: () => import(${JSON.stringify(COMPONENT_PREFIX + c.component.id)}),`,
          )
          .join('\n')
        return `export const contentIndex = ${JSON.stringify(index)};\nexport const loadComponentContent = {\n${loaders}\n};\n`
      }

      const componentId = id.slice(RESOLVED.length + 1)
      const found = components.find((c) => c.component.id === componentId)
      if (!found) this.error(`Unknown content component "${componentId}"`)
      const { lessons, exam, lab, cheatsheet } = found
      return `export default ${JSON.stringify({ lessons, exam, lab, cheatsheet })};\n`
    },
    configureServer(s) {
      server = s
      s.watcher.add([CONTENT_DIR, VISUALS_DIR])
      const reload = (file: string) => {
        if (!file.startsWith(CONTENT_DIR) && !file.startsWith(VISUALS_DIR)) return
        for (const mod of server?.moduleGraph.idToModuleMap.values() ?? []) {
          if (mod.id?.startsWith(RESOLVED)) server?.moduleGraph.invalidateModule(mod)
        }
        server?.ws.send({ type: 'full-reload' })
      }
      s.watcher.on('add', reload)
      s.watcher.on('change', reload)
      s.watcher.on('unlink', reload)
    },
  }
}
