import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import IcebergConcurrentCommit, {
  ColumnIds,
  FormatVersions,
  TwoCommits,
  TwoCatalogs,
} from './iceberg-concurrent-commit'
import { run, send, stateOf } from './kit/sim'
import {
  JOBS,
  raceOf,
  request,
  WRITERS,
  type JobId,
  type RaceEvent,
  type RaceState,
  type Writer,
} from './models/iceberg-concurrent-commit'

const IDS = Object.keys(JOBS) as JobId[]
const go = (writer: Writer): RaceEvent => ({ type: 'advance', writer })

/** Both jobs prepare on snapshot 10, B commits, A is refused and checks again. */
const outcome = (a: JobId, b: JobId) => {
  const race = raceOf(a, b)
  const events = (['A', 'B', 'A', 'B', 'B', 'A', 'A'] as const).map(go)
  return stateOf(race, run(race, events)).s.writers.A.phase === 'checked' ? 'fits' : 'conflict'
}

describe('iceberg-concurrent-commit model', () => {
  test('which second commits fit on top of the first', () => {
    const table = Object.fromEntries(
      IDS.map((a) => [a, IDS.filter((b) => outcome(a, b) === 'conflict')]),
    )
    expect(table).toEqual({
      append: [],
      compact: ['compact', 'delete'],
      delete: ['append', 'compact', 'delete'],
      'delete-other': ['delete-other'],
    })
  })

  // Whatever the jobs and the order: every commit replaces files that were in the table, and
  // the table is what the log of commits says.
  test('holds for every pair of jobs and every order', () => {
    for (const a of IDS)
      for (const b of IDS) {
        const race = raceOf(a, b)
        const seen = new Set<string>()
        const visit = (state: typeof race.initial, depth: number) => {
          const { s, question } = state
          const key = JSON.stringify(state)
          if (seen.has(key)) return
          seen.add(key)
          const files = new Set(race.initial.s.files.map((f) => f.name))
          for (const c of s.log) {
            for (const name of c.removed)
              if (!files.delete(name)) throw new Error(`${name} was gone: ${key}`)
            for (const f of c.added) {
              if (files.has(f.name)) throw new Error(`${f.name} twice: ${key}`)
              files.add(f.name)
            }
          }
          if (files.size !== s.files.length || !s.files.every((f) => files.has(f.name)))
            throw new Error(`Table is wrong: ${key}`)
          if (s.current !== 10 + s.log.length) throw new Error(`Pointer is wrong: ${key}`)
          if (question && !question.options.includes(question.answer))
            throw new Error(`Question is wrong: ${key}`)
          for (const w of WRITERS)
            for (const line of request(s, w).lines)
              if (line.length > 34) throw new Error(`Too long: ${line}`)
          if (depth === 0) return
          for (const w of WRITERS) {
            const to = race.step(state, go(w))?.state
            if (to) visit(to, depth - 1)
          }
        }
        visit(race.initial, 14)
        expect(seen.size).toBeGreaterThan(15)
      }
  })

  test('the request of a job keeps its answer while the other job works', () => {
    const race = raceOf('append', 'delete')
    const last = (events: Writer[], writer: Writer) =>
      request(stateOf(race, run(race, events.map(go))).s, writer).lines.at(-1)
    expect(last(['A', 'A', 'A', 'B'], 'A')).toBe('-- 200 OK')
    expect(last(['A', 'A', 'B', 'B', 'A', 'B', 'B'], 'B')).toBe('-- 409, then the check failed')
  })

  test('a delete that runs again finds the customer where the first delete left the rows', () => {
    const race = raceOf('delete', 'delete')
    const events = (['A', 'A', 'A', 'B'] as const).map(go)
    expect(stateOf(race, run(race, events)).s.writers.B.removes).toEqual(['a-rest'])
  })

  test('Forward always ends with both jobs committed', () => {
    for (const a of IDS)
      for (const b of IDS) {
        const race = raceOf(a, b)
        let history = run(race, [])
        for (let i = 0; i < 30; i++) {
          const { question } = stateOf(race, history)
          if (question && question.prediction === undefined)
            history = send(race, history, { type: 'predict', value: null })
          const e = race.next(stateOf(race, history))
          if (!e) break
          history = send(race, history, e)
        }
        const s: RaceState = stateOf(race, history).s
        expect(WRITERS.map((w) => s.writers[w].phase)).toEqual(['committed', 'committed'])
      }
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const place = (name: string) => within(screen.getByRole('region', { name }))

describe('iceberg-concurrent-commit visual', () => {
  test('a delete breaks the compaction; an append does not', async () => {
    const user = userEvent.setup()
    const { container } = render(<IcebergConcurrentCommit />)
    for (let i = 0; i < 6; i++) await user.click(button('Forward'))
    expect(screen.getByText('-- 409 CommitFailedException')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
    await user.click(screen.getByRole('radio', { name: 'Yes, it commits on top' }))
    await user.click(button('Lock in'))
    await user.click(button('Forward'))
    expect(screen.getByRole('status')).toHaveTextContent('Result: No, the job must run again')
    expect(place('Job A').getByText(/Missing required files to delete: dec5-1/)).toBeInTheDocument()
    expect(button('A: Run the job again')).toBeInTheDocument()

    const jobB = within(screen.getAllByRole('group', { name: 'Job B' })[0] as HTMLElement)
    await user.click(jobB.getByRole('radio', { name: 'Append late rows to 5 Dec' }))
    for (let i = 0; i < 6; i++) await user.click(button('Forward'))
    await user.click(button('Skip'))
    await user.click(button('Forward'))
    await user.click(button('Forward'))
    expect(place('REST catalog').getByText('snapshot 12')).toBeInTheDocument()
    expect(place('Data files of the current snapshot').getByText(/a-big/)).toBeInTheDocument()
  })
})

test('answering the question keeps the refused request on screen', async () => {
  const user = userEvent.setup()
  render(<IcebergConcurrentCommit />)
  for (const name of ['B: Read and write files', 'B: Refresh and check'])
    await user.click(button(name))
  for (const name of ['A: Read and write files', 'A: Refresh and check', 'A: Ask to commit'])
    await user.click(button(name))
  await user.click(button('B: Ask to commit'))
  await user.click(button('Skip'))
  expect(screen.getByText('Commit request of job B')).toBeInTheDocument()
  expect(screen.getByText('-- 409 CommitFailedException')).toBeInTheDocument()
})

describe('small views of the Learn steps', () => {
  test('two catalogs split the table, and moving over loses the old commits', async () => {
    const user = userEvent.setup()
    const { container } = render(<TwoCatalogs />)
    await user.click(button('Flink adds 100 rows'))
    await user.click(button('Spark adds 100 rows'))
    expect(place('Hive Metastore').getByText('1,100 rows')).toBeInTheDocument()
    expect(place('REST catalog').getByText('1,100 rows')).toBeInTheDocument()
    expect(screen.getByText('1,200 rows')).toBeInTheDocument()
    await user.click(button('Move Flink to REST'))
    await user.click(button('Flink adds 100 rows'))
    expect(place('Hive Metastore').getByText('1,100 rows')).toBeInTheDocument()
    expect(place('REST catalog').getByText('1,200 rows')).toBeInTheDocument()
    expect(screen.getByText('1,300 rows')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test.each([
    ['A', 'B'],
    ['B', 'A'],
  ])('jobs on different files both commit when %s is first', async (first, second) => {
    const user = userEvent.setup()
    const { container } = render(<TwoCommits />)
    await user.click(button(`${first}: Ask to commit`))
    await user.click(button(`${second}: Ask to commit`))
    expect(place('REST catalog').getByText('409, refused')).toBeInTheDocument()
    await user.click(button(`${second}: Retry: refresh, check`))
    await user.click(button(`${second}: Ask to commit`))
    const files = place('Data files of the current snapshot')
    expect(files.getByText(/a-big/)).toBeInTheDocument()
    expect(files.getByText(/b-rest/)).toBeInTheDocument()
    expect(files.queryByText(/dec/)).toBeNull()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('the oldest reader in use limits the format version', async () => {
    const user = userEvent.setup()
    const { container } = render(<FormatVersions />)
    expect(screen.getAllByText('possible')).toHaveLength(1)
    expect(screen.getByText('not for Flink, Export script')).toBeInTheDocument()
    await user.click(button('Export script, up to v1'))
    expect(screen.getByText(/can go up to v2/)).toBeInTheDocument()
    await user.click(button('Flink, up to v2'))
    expect(screen.getAllByText('possible')).toHaveLength(3)
    expect(await seriousViolations(container)).toEqual([])
  })

  test('ids keep their values and never revive dropped data', async () => {
    const user = userEvent.setup()
    const { container } = render(<ColumnIds />)
    await user.click(button('Swap the two names'))
    expect(
      screen.getByRole('row', { name: /^first_name \(id 3\) Ana Silva ?✕ wrong$/ }),
    ).toBeInTheDocument()
    await user.click(button('Drop segment'))
    await user.click(button('Add segment'))
    expect(
      screen.getByRole('row', { name: /^segment \(id 5\) null b2b ?✕ wrong$/ }),
    ).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
