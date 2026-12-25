import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { startAt } from './kit/sim'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  CLUSTER,
  code,
  filesRead,
  KEY_LIST,
  MACHINE,
  mayHold,
  range,
  type ClusterState,
  type Column,
  type DataFile,
} from './models/liquid-clustering'
import { PredictOnce } from './predict-once'

const span = ([min, max]: [number, number]) => (min === max ? String(min) : `${min}–${max}`)

function FileToken({ s, file }: { s: ClusterState; file: DataFile }) {
  const read = mayHold(file, s.query)
  return (
    <Token
      id={`f${file.id}`}
      {...(file.id > 4 && { from: `f${1 + ((file.id - 1) % 4)}` })}
      {...(read ? { state: 'active', word: 'read' } : { state: 'stale', word: 'skipped' })}
    >
      <strong>f{file.id}</strong> day {span(range(file, 'order_date'))} · customer{' '}
      {span(range(file, 'customer_id'))}
      <br />
      rows {file.rows.map((r) => `${r.d}:${r.c}`).join('  ')}
      <br />
      {file.by !== null
        ? `clustered by ${KEY_LIST[file.by]}`
        : file.noKeys
          ? 'written without keys'
          : 'not clustered'}
    </Token>
  )
}

function Files({ s, still }: { s: ClusterState; still: boolean }) {
  return (
    <Scene still={still}>
      <Place
        name={`main.sales.orders, keys: ${s.keys ? KEY_LIST[s.keys] : 'none'}`}
        kind="store"
        stack
      >
        {s.files.map((f) => (
          <FileToken key={f.id} s={s} file={f} />
        ))}
      </Place>
    </Scene>
  )
}

const QUERIES: readonly { value: Column; label: string }[] = [
  { value: 'customer_id', label: 'customer_id = 3' },
  { value: 'order_date', label: "order_date = '2026-03-02'" },
]

export default function LiquidClustering() {
  const sim = useSim(MACHINE)
  const { s } = sim.state
  const event = sim.event && sim.event.type !== 'predict' ? sim.event : null
  const read = filesRead(s.files, s.query)
  return (
    <VisualFrame id="liquid-clustering">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="The query filters on"
            options={QUERIES}
            value={s.query}
            onChange={(column) => sim.send({ type: 'query', column })}
          />
          <SimColumns
            side={
              <>
                <CodePanel label="Databricks SQL" lines={code(s, event)} />
                <div className="readouts">
                  <Readout
                    value={`${read} of ${s.files.length}`}
                    label="files read"
                    tone={read * 2 <= s.files.length ? 'good' : 'bad'}
                  />
                  <Readout value={String(s.removed)} label="old files waiting for VACUUM" />
                </div>
                <p className="viz__note">
                  Rows are shown as day:customer. Four rows a file is an example; real files hold
                  far more.
                </p>
              </>
            }
          >
            <Files s={s} still={reducedMotion} />
            <SimPlayer sim={sim} />
            <PredictOnce sim={sim} />
            <SimActions
              sim={sim}
              label="ALTER TABLE ... CLUSTER BY"
              actions={[
                { label: 'customer_id', event: { type: 'alter', keys: 'customer_id' } },
                { label: 'order_date', event: { type: 'alter', keys: 'order_date' } },
                { label: 'both', event: { type: 'alter', keys: 'both' } },
                { label: 'NONE', event: { type: 'alter', keys: null } },
              ]}
            />
            <SimActions
              sim={sim}
              label="Run"
              actions={[
                { label: 'OPTIMIZE', event: { type: 'optimize', full: false } },
                { label: 'OPTIMIZE FULL', event: { type: 'optimize', full: true } },
              ]}
            />
            <SimActions
              sim={sim}
              label="Break it"
              actions={[{ label: 'New orders arrive', event: { type: 'insert' } }]}
            />
          </SimColumns>
        </>
      )}
    </VisualFrame>
  )
}

// Another change of keys than in the quick check: the table starts clustered by customer.
const CLUSTERED = startAt(
  CLUSTER,
  [
    { type: 'optimize', full: false },
    { type: 'query', column: 'order_date' },
  ],
  "Clustered by customer_id. The query now asks for order_date = '2026-03-02' and reads every file.",
)

/** Learn step 2: ALTER rewrites nothing; only OPTIMIZE FULL moves the old rows. */
export function ReclusterKeys() {
  const sim = useSim(CLUSTERED)
  return (
    <VisualFrame id="recluster-keys">
      {({ reducedMotion }) => (
        <>
          <Files s={sim.state} still={reducedMotion} />
          <MiniSim
            sim={sim}
            label="Run"
            actions={[
              { label: 'ALTER to order_date', event: { type: 'alter', keys: 'order_date' } },
              { label: 'OPTIMIZE', event: { type: 'optimize', full: false } },
              { label: 'OPTIMIZE FULL', event: { type: 'optimize', full: true } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}
