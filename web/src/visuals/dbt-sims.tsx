// The See simulations of the dbt topic.
import { CodePanel } from './kit/CodePanel'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'
import * as M from './models/dbt-sims'
import { NODES, parentsOf } from './models/dbt-views'
import { row, table } from './models/model-parts'
import type { Asked, PredictEvent } from './models/predict-once'
import { PredictOnce } from './predict-once'
import { Layout, Pick } from './sim-layout'

const RUN_CODE = [
  '-- stg_orders.sql (view)',
  'select … from {{ source(…) }}',
  '-- revenue.sql (table)',
  'select count(*) as orders',
  "from {{ ref('stg_orders') }}",
]

export function DbtRunSteps() {
  const sim = useSim(M.RUN_STEPS)
  const s = sim.state
  return (
    <VisualFrame id="dbt-run-steps">
      {() => (
        <Layout<M.StepsState, M.StepsEvent>
          sim={sim}
          codeLabel="The project"
          tables={[
            table(
              'In the database',
              ['Object', 'Orders'],
              [
                row(['raw.orders', s.raw], undefined, 'loaded by others'),
                s.view
                  ? row(['stg_orders', s.raw], 'active', 'view')
                  : row(['stg_orders', '–'], 'stale', 'not there'),
                s.stored === null
                  ? row(['revenue', '–'], 'stale', 'not there')
                  : s.stored === s.raw
                    ? row(['revenue', s.stored], 'active', 'table')
                    : row(['revenue', s.stored], 'failed', 'table, behind'),
              ],
            ),
          ]}
          code={RUN_CODE}
          {...(s.at === 1 && { current: [0, 1, 2, 3, 4] })}
          {...(s.at === 2 && { current: 1 })}
          {...(s.at === 3 && { current: [3, 4] })}
          stats={[
            {
              value: ['not started', 'reads files', 'sends SQL', 'sends SQL', 'ended'][
                s.at
              ] as string,
              label: 'what dbt does',
            },
            {
              value: ['nothing', 'nothing', 'stores a query', 'computes', 'nothing'][
                s.at
              ] as string,
              label: 'what the database does for dbt',
            },
          ]}
          actions={[
            {
              label: s.at === 4 ? 'Start dbt run again' : 'Next step of dbt run',
              event: { type: 'step' },
            },
            { label: 'A new order is loaded', event: { type: 'row' } },
          ]}
        />
      )}
    </VisualFrame>
  )
}

export function DbtSchemaPerTarget() {
  const sim = useSim(M.SCHEMAS)
  const s = sim.state
  const who = { dev_ana: 'Ana', ci_pr_482: 'the CI job', prod: 'all reports' } as const
  return (
    <VisualFrame id="dbt-schema-per-target">
      {() => (
        <Layout<M.PlaceState, M.PlaceEvent>
          sim={sim}
          codeLabel="Command"
          tables={[
            table(
              'customer_revenue',
              ['Schema', 'Version', 'Read by'],
              M.PLACES.map((p) => {
                const v = s.built[p]
                const cells = [p, v || '–', who[p]]
                return v === 2
                  ? row(cells, 'new', 'new')
                  : v === 1
                    ? row(cells)
                    : row(cells, 'stale', 'empty')
              }),
            ),
          ]}
          code={[
            'dbt build                # dev_ana',
            'dbt build --target ci    # ci_pr_…',
            'dbt build --target prod  # prod',
          ]}
          stats={[
            { value: `version ${s.ana}`, label: 'code on the branch of Ana' },
            { value: `version ${s.main}`, label: 'code on main' },
          ]}
          actions={[
            { label: 'Ana edits the model', event: { type: 'edit' } },
            { label: 'Ana builds', event: { type: 'dev' } },
            { label: 'CI builds', event: { type: 'ci' } },
            { label: 'Merge to main', event: { type: 'merge' } },
            { label: 'Run the nightly job', event: { type: 'prod' } },
          ]}
        />
      )}
    </VisualFrame>
  )
}

const NODE_LOOK = {
  open: [undefined, 'open'],
  built: ['active', 'OK'],
  failed: ['failed', 'ERROR'],
  skipped: ['stale', 'SKIP'],
} as const

function FailRun({ broken }: { broken: M.Broken }) {
  const sim = useSim(M.FAILS[broken])
  const { s } = sim.state
  const states = Object.values(s.nodes)
  return (
    <Layout<Asked<M.FailState>, M.FailEvent | PredictEvent>
      sim={sim}
      codeLabel="Command"
      tables={[
        table(
          'dbt build',
          ['Model', 'reads'],
          NODES.map((n) => {
            const [state, word] = NODE_LOOK[s.nodes[n]]
            return row([n, parentsOf(n).join(', ') || 'raw data'], state, word)
          }),
        ),
      ]}
      code={['dbt build', '# repair the model, then', 'dbt retry']}
      current={s.retried ? 2 : s.fixed ? 1 : 0}
      stats={[
        { value: String(states.filter((x) => x === 'built').length), label: 'built' },
        {
          value: String(M.skipped(s)),
          label: 'skipped',
          tone: M.skipped(s) ? 'bad' : 'neutral',
        },
      ]}
      question={<PredictOnce sim={sim} />}
      actions={[
        { label: 'Next model', event: { type: 'next' } },
        { label: 'Repair the model', event: { type: 'fix' } },
        { label: 'dbt retry', event: { type: 'retry' } },
      ]}
    />
  )
}

export const DbtFailedNode = () => (
  <Pick
    id="dbt-failed-node"
    label="The error is in"
    options={M.BROKEN.map((value) => ({ value, label: value }))}
    first="stg_orders"
  >
    {(broken) => <FailRun key={broken} broken={broken} />}
  </Pick>
)

function IncRun({ window }: { window: M.Window }) {
  const sim = useSim(M.INCS[window])
  const s = sim.state
  const lost = M.behind(s)
  return (
    <Layout<M.IncState, M.IncEvent>
      sim={sim}
      codeLabel="Filter of the model"
      tables={[
        table(
          'Orders',
          ['order', 'stg_orders', 'fct_orders'],
          s.source.map((r) => {
            const t = s.table.find((x) => x.id === r.id)
            const cells = [r.id, `${r.status}, ${r.day} Dec`, t ? t.status : '–']
            return !t
              ? row(cells, 'failed', 'missing')
              : t.status === r.status
                ? row(cells, 'active', 'the same')
                : row(cells, 'failed', 'old version')
          }),
        ),
      ]}
      code={[
        '{% if is_incremental() %}',
        'where loaded_at >= (',
        '  select max(loaded_at)',
        `    - interval ${M.WINDOWS[window].sql}`,
        '  from {{ this }})',
        '{% endif %}',
      ]}
      {...(s.last === 'run' && { current: [1, 2, 3, 4] })}
      stats={[
        { value: String(s.read), label: 'rows read by the last run' },
        {
          value: String(lost),
          label: 'orders missing or old in the table',
          tone: lost ? 'bad' : 'good',
        },
      ]}
      actions={[
        { label: 'dbt run', event: { type: 'run' } },
        { label: 'dbt run --full-refresh', event: { type: 'full' } },
        { label: 'A new order', event: { type: 'new' } },
        { label: 'Order 2 is paid', event: { type: 'change' } },
        { label: 'A late order', event: { type: 'late' } },
      ]}
    />
  )
}

export const DbtIncrementalRun = () => (
  <Pick
    id="dbt-incremental-run"
    label="Filter"
    options={M.WINDOW_IDS.map((value) => ({ value, label: M.WINDOWS[value].label }))}
    first="hour"
  >
    {(window) => <IncRun key={window} window={window} />}
  </Pick>
)

function JobRun({ job }: { job: M.Job }) {
  const sim = useSim(M.JOB_RUNS[job])
  const { s } = sim.state
  const done = s.at === 4
  const step = (at: number, cells: string[], good: boolean, word: string) =>
    done
      ? row(cells, 'active', 'OK')
      : s.at >= at
        ? row(cells, good ? 'active' : 'failed', word)
        : row(cells, undefined, 'open')
  const test = (at: number) => step(at, ['unique test', 'stg_orders'], false, 'FAIL')
  return (
    <Layout<Asked<M.JobState>, M.JobEvent | PredictEvent>
      sim={sim}
      codeLabel="The job"
      tables={[
        table(
          'Steps, in this order',
          ['Step', 'Object'],
          job === 'build'
            ? [
                step(1, ['build', 'stg_orders'], true, 'OK'),
                test(2),
                step(3, ['build', 'customer_revenue'], false, 'SKIP'),
              ]
            : [
                step(1, ['build', 'stg_orders'], true, 'OK'),
                step(2, ['build', 'customer_revenue'], true, 'OK'),
                test(3),
              ],
        ),
      ]}
      code={job === 'build' ? ['dbt build'] : ['dbt run', 'dbt test']}
      current={job === 'run' && s.at === 3 ? 1 : 0}
      stats={[
        {
          value: String(s.report),
          label: 'revenue in the report',
          tone: s.report === M.DOUBLED ? 'bad' : 'good',
        },
        {
          value:
            s.report === M.DOUBLED ? 'wrong' : s.report === M.TODAY ? 'right, new' : 'right, old',
          label: 'what the reader gets',
          tone: s.report === M.DOUBLED ? 'bad' : 'good',
        },
      ]}
      question={<PredictOnce sim={sim} />}
      actions={[
        { label: 'Next step', event: { type: 'next' } },
        { label: 'Remove the doubled row', event: { type: 'fix' } },
        { label: 'Run the job again', event: { type: 'again' } },
      ]}
    />
  )
}

export const DbtBuildOrRun = () => (
  <Pick
    id="dbt-build-or-run"
    label="The job uses"
    options={[
      { value: 'run', label: 'run, then test' },
      { value: 'build', label: 'build' },
    ]}
    first="run"
  >
    {(job) => <JobRun key={job} job={job} />}
  </Pick>
)

export function DbtSnapshotHistory() {
  const sim = useSim(M.HISTORY)
  const s = sim.state
  return (
    <VisualFrame id="dbt-snapshot-history">
      {() => (
        <Layout<M.HistoryState, M.HistoryEvent>
          sim={sim}
          codeLabel="YAML, shortened"
          tables={[
            table(
              `customers in the source, ${s.day} December`,
              ['name', 'country'],
              s.deleted ? [] : [row(['ana', M.countryNow(s) ?? ''])],
              'the row is gone',
            ),
            M.historyTable(s),
          ]}
          code={[
            'name: customers_history',
            "relation: source('raw', …)",
            'unique_key: id',
            'strategy: check',
            'check_cols: [country_code]',
            'hard_deletes: new_record',
          ]}
          stats={[
            { value: String(s.unseen), label: 'changes since the last snapshot' },
            {
              value: String(s.missed),
              label: 'changes that no snapshot saw',
              tone: s.missed ? 'bad' : 'neutral',
            },
          ]}
          actions={[
            { label: 'dbt snapshot', event: { type: 'snap' } },
            { label: 'Ana moves', event: { type: 'move' } },
            { label: 'Ana is deleted', event: { type: 'delete' } },
          ]}
        />
      )}
    </VisualFrame>
  )
}

export function DbtJinjaRender() {
  const sim = useSim(M.JINJA)
  const s = sim.state
  const out = M.jinjaOutput(s.count, s.at)
  return (
    <VisualFrame id="dbt-jinja-render">
      {() => (
        <Layout<M.JinjaState, M.JinjaEvent>
          sim={sim}
          codeLabel="Your template"
          tables={[]}
          scene={
            <CodePanel
              label="The SQL that is written"
              lines={out.length ? out : ['-- still empty']}
            />
          }
          code={M.jinjaTemplate(s.count)}
          current={M.jinjaCurrent(s.count, s.at)}
          stats={[
            { value: '7', label: 'lines in the template' },
            { value: String(out.length), label: 'lines of SQL' },
          ]}
          actions={[
            { label: 'Next line', event: { type: 'line' } },
            { label: 'Add a status', event: { type: 'add' } },
          ]}
        />
      )}
    </VisualFrame>
  )
}

function RenameRun({ design }: { design: M.Design }) {
  const sim = useSim(M.RENAMES[design])
  const { s } = sim.state
  const staging = design === 'staging'
  const ok = staging ? s.fixed === 1 : null
  return (
    <Layout<Asked<M.RenameState>, M.RenameEvent | PredictEvent>
      sim={sim}
      codeLabel="Model"
      tables={[
        table(
          'Models',
          ['Model', 'reads'],
          [
            ...(staging
              ? [
                  !s.renamed
                    ? row(['stg_orders', 'raw.orders'])
                    : ok
                      ? row(['stg_orders', 'raw.orders'], 'active', 'repaired')
                      : row(['stg_orders', 'raw.orders'], 'failed', 'ERROR'),
                ]
              : []),
            ...M.MARTS.map((m, i) => {
              const cells = [m, staging ? 'stg_orders' : 'raw.orders']
              if (!s.renamed) return row(cells)
              if (staging) return ok ? row(cells, 'active', 'OK') : row(cells, 'stale', 'SKIP')
              return i < s.fixed ? row(cells, 'active', 'repaired') : row(cells, 'failed', 'ERROR')
            }),
          ],
        ),
      ]}
      code={
        staging
          ? [
              '-- stg_orders.sql',
              `select ${ok ? 'total as amount' : 'amount'}, …`,
              'from {{ source(…) }}',
            ]
          : [
              '-- each of the four marts',
              `select sum(${s.fixed ? 'total' : 'amount'}) …`,
              'from {{ source(…) }}',
            ]
      }
      {...(s.fixed > 0 && { current: 1 })}
      stats={[{ value: String(s.fixed), label: 'files changed so far' }]}
      question={<PredictOnce sim={sim} />}
      actions={[
        { label: 'The source renames amount', event: { type: 'rename' } },
        { label: 'Repair the next file', event: { type: 'fix' } },
      ]}
    />
  )
}

export const DbtRenameColumn = () => (
  <Pick
    id="dbt-rename-column"
    label="The marts read"
    options={[
      { value: 'direct', label: 'the raw table' },
      { value: 'staging', label: 'a staging model' },
    ]}
    first="direct"
  >
    {(design) => <RenameRun key={design} design={design} />}
  </Pick>
)

const RUNNER_CODE: Record<M.Runner, readonly string[]> = {
  one: ['BashOperator(', '  task_id="dbt",', '  bash_command="dbt build",', '  retries=1)'],
  cosmos: ['DbtTaskGroup(', '  group_id="shop",', '  project_config=…,', '  profile_config=…)'],
}

function RetryRun({ runner }: { runner: M.Runner }) {
  const sim = useSim(M.RETRIES[runner])
  const { at } = sim.state.s
  const { models, starts } = M.effort(runner, at)
  return (
    <Layout<Asked<M.RetryState>, M.RetryEvent | PredictEvent>
      sim={sim}
      tables={[M.airflowTable(runner, at)]}
      code={RUNNER_CODE[runner]}
      stats={[
        { value: String(models), label: 'models worked on, with repeats' },
        { value: String(starts), label: 'starts of dbt' },
      ]}
      question={<PredictOnce sim={sim} />}
      actions={[{ label: 'Go on', event: { type: 'go' } }]}
    />
  )
}

export const DbtCosmosRetry = () => (
  <Pick
    id="dbt-cosmos-retry"
    label="dbt runs as"
    options={[
      { value: 'one', label: 'one task' },
      { value: 'cosmos', label: 'a Cosmos task group' },
    ]}
    first="one"
  >
    {(runner) => <RetryRun key={runner} runner={runner} />}
  </Pick>
)
