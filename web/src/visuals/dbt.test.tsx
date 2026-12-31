import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import * as Sims from './dbt-sims'
import * as Views from './dbt-views'
import type { Machine } from './kit/sim'
import * as M from './models/dbt-sims'
import * as V from './models/dbt-views'
import type { Asked, PredictEvent } from './models/predict-once'

/** Runs a machine with a question to its end, without an answer. */
const end = <S, E>(m: Machine<Asked<S>, E | PredictEvent>) =>
  toEnd(m, m.initial, { type: 'predict', value: null }).s
const events = <T extends string>(...types: T[]) => types.map((type) => ({ type }))

describe('the results match dbt', () => {
  test('a view follows the source, a table waits for the next run', () => {
    for (const s of reachable(M.RUN_STEPS, events('step', 'row')))
      if (s.stored !== null) expect(s.view).toBe(true)
    expect(toEnd(M.RUN_STEPS, M.RUN_STEPS.initial)).toMatchObject({ raw: 4, stored: 4 })
  })

  test('production only gets what is on main', () => {
    for (const s of reachable(M.SCHEMAS, events('edit', 'dev', 'ci', 'merge', 'prod'))) {
      expect(s.built.prod).toBeLessThanOrEqual(s.main)
      if (s.main === 2) expect(s.built.ci_pr_482).toBe(2)
    }
    expect(toEnd(M.SCHEMAS, M.SCHEMAS.initial).built.prod).toBe(2)
  })

  test('a failure skips the models that need it, and retry repairs all', () => {
    for (const broken of M.BROKEN) {
      const m = M.FAILS[broken]
      const most = Math.max(
        ...reachable(m, [
          ...events('next', 'fix', 'retry'),
          { type: 'predict' as const, value: null },
        ]).map((x) => M.skipped(x.s)),
      )
      expect(most).toBe(M.SKIPS[broken])
      expect(new Set(Object.values(end(m).nodes))).toEqual(new Set(['built']))
    }
  })

  test('a short filter never finds a late row', () => {
    const run = (w: M.Window) => {
      const m = M.INCS[w]
      const types = ['run', 'new', 'run', 'late', 'run'] as const
      return types.reduce((s, type) => m.step(s, { type })?.state ?? s, m.initial)
    }
    expect(M.behind(run('hour'))).toBe(1)
    expect(M.behind(run('days'))).toBe(0)
    for (const w of M.WINDOW_IDS) {
      const all = reachable(M.INCS[w], events('run', 'full', 'new', 'change', 'late'))
      for (const s of all) {
        const ids = s.table.map((r) => r.id)
        expect(new Set(ids).size).toBe(ids.length)
        if (s.last === 'full') expect(M.behind(s)).toBe(0)
      }
      expect(M.behind(toEnd(M.INCS[w], M.INCS[w].initial))).toBe(0)
    }
  })

  test('only build keeps the doubled row out of the report', () => {
    const seen = (job: M.Job) =>
      new Set(
        reachable(M.JOB_RUNS[job], [
          ...events('next', 'fix', 'again'),
          { type: 'predict' as const, value: null },
        ]).map((x) => x.s.report),
      )
    expect(seen('build')).toEqual(new Set([M.YESTERDAY, M.TODAY]))
    expect(seen('run')).toEqual(new Set([M.YESTERDAY, M.DOUBLED, M.TODAY]))
    for (const job of M.JOBS) expect(end(M.JOB_RUNS[job]).report).toBe(M.TODAY)
  })

  test('history has one open version, and no gaps', () => {
    for (const s of reachable(M.HISTORY, events('move', 'delete', 'snap'))) {
      if (s.versions.length) expect(s.versions.filter((v) => v.to === null)).toHaveLength(1)
      s.versions.slice(1).forEach((v, i) => expect(s.versions[i]?.to).toBe(v.from))
    }
    const last = toEnd(M.HISTORY, M.HISTORY.initial)
    expect(last.missed).toBe(1)
    expect(last.versions.at(-1)?.deleted).toBe(true)
  })

  test('the loop writes two lines for each status', () => {
    const lines = [2, 3].map((n) => M.jinjaOutput(n, M.jinjaSteps(n)).length)
    expect(lines).toEqual([7, 9])
    expect(toEnd(M.JINJA, M.JINJA.initial)).toEqual({ count: 3, at: 7 })
  })

  test('one file against four, and one model against five', () => {
    expect(M.DESIGNS.map((d) => end(M.RENAMES[d]).fixed)).toEqual([4, 1])
    expect(M.RUNNERS.map((r) => M.effort(r, end(M.RETRIES[r]).at))).toEqual([
      { models: 10, starts: 2 },
      { models: 6, starts: 6 },
    ])
  })

  test('every question has its answer among the options', () => {
    const machines = [
      ...Object.values(M.FAILS),
      ...Object.values(M.JOB_RUNS),
      ...Object.values(M.RENAMES),
      ...Object.values(M.RETRIES),
    ] as Machine<Asked<unknown>, PredictEvent>[]
    for (const m of machines) {
      let s = m.initial
      while (!s.question) {
        const e = m.next(s)
        const out = e && m.step(s, e)
        if (!out) throw new Error('no question')
        s = out.state
      }
      expect(s.question.options).toContain(s.question.answer)
    }
  })

  test('code fits on a phone', () => {
    const cases = [
      ...(['view', 'table'] as const).map(V.modelCompile),
      ...(['dev', 'dev-marts', 'prod-marts'] as const).map(V.customSchema),
      ...V.SELECTIONS.map(V.selectNodes),
      ...V.MATERIALS.map(V.materializations),
      ...(['unique', 'not_null', 'accepted'] as const).map(V.testQuery),
      ...V.DELETES.map(V.snapshotDelete),
      ...(['1', '2', '3'] as const).map(V.jinjaLoop),
      ...(['stg-source', 'mart-stg', 'mart-source', 'stg-mart'] as const).map(V.layerRules),
      ...V.BEHAVIORS.map(V.cosmosTasks),
    ]
    const lines = [
      ...cases.flatMap((c) => c.code),
      ...M.jinjaTemplate(2),
      ...M.jinjaTemplate(3),
      ...M.jinjaOutput(3, 7),
    ]
    expect(lines.filter((l) => l.length > 35)).toEqual([])
    for (const c of cases)
      for (const t of c.tables) for (const r of t.rows) expect(r.cells).toHaveLength(t.cols.length)
  })
})

describe('screens', () => {
  test('a loaded order is in the view, and not yet in the table', () => {
    render(<Sims.DbtRunSteps />)
    const step = screen.getByRole('button', { name: 'Next step of dbt run' })
    for (let i = 0; i < 4; i++) fireEvent.click(step)
    fireEvent.click(screen.getByRole('button', { name: 'A new order is loaded' }))
    expect(screen.getAllByText(/table, behind/).length).toBeGreaterThan(0)
  })

  test('no serious accessibility problems', async () => {
    const { container } = render(
      <>
        {[...Object.values(Sims), ...Object.values(Views)].map((View, i) => (
          <View key={i} />
        ))}
      </>,
    )
    expect(await seriousViolations(container)).toEqual([])
  })
})
