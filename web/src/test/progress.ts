import { vi } from 'vitest'

import { buildCatalog, type Catalog } from '../progress/catalog'
import { ProgressStore } from '../progress/store'

/** An in-memory store whose record methods are spies. */
export function spyProgress(catalog: Catalog = buildCatalog([])) {
  const store = new ProgressStore(catalog, undefined)
  vi.spyOn(store, 'recordAnswer')
  vi.spyOn(store, 'recordPosition')
  vi.spyOn(store, 'recordLessonComplete')
  vi.spyOn(store, 'recordExamAttempt')
  return store
}
