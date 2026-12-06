import { finalIndex, loadFinal } from 'virtual:content'

import type { SyllabusId } from '../content/syllabus'
import type { FinalBundle, FinalSummary } from './types'

// One cached promise per syllabus, so React's use() sees a stable promise.
const cache = new Map<SyllabusId, Promise<FinalBundle>>()

export function finalBundle(syllabus: SyllabusId): Promise<FinalBundle> {
  let promise = cache.get(syllabus)
  if (!promise) {
    const load = loadFinal[syllabus]
    promise = load
      ? load().then((m) => m.default)
      : Promise.resolve<FinalBundle>({ syllabus, questions: [], cases: {} })
    cache.set(syllabus, promise)
  }
  return promise
}

export function finalSummary(syllabus: SyllabusId): FinalSummary {
  return finalIndex.find((f) => f.syllabus === syllabus) ?? { syllabus, live: false, bankSize: 0 }
}
