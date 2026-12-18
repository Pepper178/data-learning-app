// The syllabi, in one place. Everything that needs a syllabus id (routes, progress,
// content paths, final tests, the API's list) derives from this list. Kept free of
// app imports so the Vite plugin and content-check can use it too.

export const SYLLABUS_IDS = ['de', 'ops', 'dbx'] as const
export type SyllabusId = (typeof SYLLABUS_IDS)[number]

/** Component ids start with this prefix and a number, e.g. de6-spark, op5-gitops, dbx3-transform. */
export const COMPONENT_PREFIXES: Readonly<Record<SyllabusId, string>> = {
  de: 'de',
  ops: 'op',
  dbx: 'dbx',
}

export function isSyllabusId(value: unknown): value is SyllabusId {
  return typeof value === 'string' && (SYLLABUS_IDS as readonly string[]).includes(value)
}

/** Regex alternation of the syllabus ids: de|ops|dbx. */
export const SYLLABUS_ALT = SYLLABUS_IDS.join('|')
/** Regex alternation of the component prefixes: de|op|dbx. */
export const PREFIX_ALT = [...new Set(Object.values(COMPONENT_PREFIXES))].join('|')
