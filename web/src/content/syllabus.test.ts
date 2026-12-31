import { components, componentsOf, findLesson, lessonsOf } from './syllabus'

// The fixed list from CLAUDE.md § Names.
const EXPECTED_IDS = [
  'de1-postgres',
  'de2-modeling',
  'de12-python',
  'de13-dbt',
  'de3-mongodb',
  'de4-file-formats',
  'de5-duckdb',
  'de6-spark',
  'de7-trino',
  'de8-table-formats',
  'de9-airflow',
  'de10-streaming',
  'de11-distributed',
  'op1-linux',
  'op2-git',
  'op3-containers',
  'op4-kubernetes',
  'op5-gitops',
  'op6-observability',
  'op7-security',
  'op8-dataops',
  'dbx1-platform',
  'dbx2-ingestion',
  'dbx3-transform',
  'dbx4-jobs',
  'dbx5-cicd',
  'dbx6-troubleshoot',
  'dbx7-governance',
]

test('has exactly the 28 component ids, in syllabus order', () => {
  expect(components.map((c) => c.id)).toEqual(EXPECTED_IDS)
  expect(componentsOf('de')).toHaveLength(13)
  expect(componentsOf('ops')).toHaveLength(8)
  expect(componentsOf('dbx')).toHaveLength(7)
})

test('component codes are numbered in page order', () => {
  // Ids are permanent, because saved progress uses them; the code follows the order.
  for (const s of ['de', 'ops', 'dbx'] as const)
    componentsOf(s).forEach((c, i) =>
      expect(c.code).toBe(`${s === 'ops' ? 'OP' : s.toUpperCase()}${i + 1}`),
    )
})

test('lesson ids follow <componentId>/<nn>-<slug>', () => {
  for (const c of components) {
    const lessons = lessonsOf(c)
    expect(lessons).toHaveLength(c.lessonCount)
    for (const l of lessons) {
      // A shared lesson keeps its own component's id (e.g. de6-spark/04-joins in dbx3).
      const owner = l.shared?.home ?? c.id
      expect(l.id).toMatch(new RegExp(`^${owner}/\\d{2}-[a-z0-9-]+$`))
    }
  }
})

test('findLesson resolves known ids and rejects unknown ones', () => {
  const de1 = components.find((c) => c.id === 'de1-postgres')
  if (!de1) throw new Error('de1-postgres missing')
  expect(findLesson(lessonsOf(de1)[0]?.id)?.component.id).toBe('de1-postgres')
  expect(findLesson('de1-postgres/99-lesson')).toBeUndefined()
  expect(findLesson('nope/01-lesson')).toBeUndefined()
  expect(findLesson(undefined)).toBeUndefined()
})

test('no source links to a hosted PDF copy except the open-access paper', () => {
  const pdfs = components.filter((c) => c.source.url.endsWith('.pdf')).map((c) => c.id)
  expect(pdfs).toEqual(['de4-file-formats'])
})
