// The return value of extract on its way to load: turned into JSON, stored as a row in the
// metadata database (or as a file in object storage), and read by a task on another worker.
//
// Checked 2026-12-25:
// - XComs are for small values; the object storage backend and its threshold:
//   https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/xcoms.html
//   https://airflow.apache.org/docs/apache-airflow-providers-common-io/stable/xcom_backend.html
// - the value column is JSONB on Postgres:
//   https://github.com/apache/airflow/blob/main/airflow-core/src/airflow/models/xcom.py
// - one JSONB string cannot pass 268,435,455 bytes (tested on Postgres 17); a DataFrame is stored
//   as one string (serialized with Airflow 3.4.1).
// Example values: the sizes of the DataFrames, 24 runs a day. Simplified: a failed write is not
// retried, a killed task is started again at once.
import { predictOnce } from './predict-once'
import type { Machine, Outcome } from '../kit/sim'

export type Return = 'path' | 'ids' | 'rows' | 'huge'
export type Backend = 'database' | 'object'
export interface XcomConfig {
  value: Return
  backend: Backend
}

const PATH = 's3://lake/clicks/2026-12-05T10/'
const IDS = Array.from({ length: 300 }, (_, i) => 1000 + i * 7)
export const JSONB_LIMIT = 268_435_455
/** xcom_objectstorage_threshold: from this size on, a value goes to object storage. */
export const THRESHOLD = 10_000
export const RUNS_PER_DAY = 24
const OBJECT_PATH = 's3://xcom/…/return_value.json'

interface Value {
  label: string
  /** The Python value in the memory of the task. */
  python: string
  json: string
  bytes: number
}

export const VALUES: Record<Return, Value> = {
  path: {
    label: 'A path',
    python: 'str',
    json: JSON.stringify(PATH),
    bytes: JSON.stringify(PATH).length,
  },
  ids: {
    label: '300 ids',
    python: 'list of 300 ids',
    json: `[${IDS.slice(0, 3).join(', ')}, …]`,
    bytes: JSON.stringify(IDS).length,
  },
  rows: {
    label: '4 million rows',
    python: 'DataFrame',
    json: '{"__data__": "50415231…"}',
    bytes: 200_000_000,
  },
  huge: {
    label: '40 million rows',
    python: 'DataFrame',
    json: '{"__data__": "50415231…"}',
    bytes: 2_000_000_000,
  },
}

export function formatBytes(b: number): string {
  const short = (n: number) => n.toFixed(1).replace('.0', '')
  if (b >= 1e9) return `${short(b / 1e9)} GB`
  if (b >= 1e6) return `${(b / 1e6).toFixed(0)} MB`
  if (b >= 1e3) return `${short(b / 1e3)} kB`
  return `${b} bytes`
}

export type TaskState = 'none' | 'running' | 'success' | 'failed' | 'upstream_failed'
export interface XcomRow {
  value: string
  bytes: number
}
export interface XcomState {
  extract: TaskState
  load: TaskState
  /** What the running task holds in memory. Gone when its process ends. */
  memory: 'extract' | 'load' | null
  row: XcomRow | null
  /** Rows of other runs of today. */
  older: number
  /** The size of the value in object storage. */
  object: number
  killed: number
}
export type XcomEvent = { type: 'compute' | 'push' | 'pull' | 'finish' | 'day' | 'kill' }

/** What the backend writes for this value; null when Postgres refuses it. */
export function stored({ value, backend }: XcomConfig): { row: XcomRow; object: number } | null {
  const v = VALUES[value]
  if (backend === 'object' && v.bytes >= THRESHOLD)
    return { row: { value: `"${OBJECT_PATH}"`, bytes: OBJECT_PATH.length + 2 }, object: v.bytes }
  return v.bytes > JSONB_LIMIT ? null : { row: { value: v.json, bytes: v.bytes }, object: 0 }
}

export const databaseBytes = (s: XcomState) => (s.row?.bytes ?? 0) * (1 + s.older)
export const objectBytes = (s: XcomState) => s.object * (1 + s.older)

function step(c: XcomConfig, s: XcomState, e: XcomEvent): Outcome<XcomState> | null {
  const v = VALUES[c.value]
  const size = formatBytes(v.bytes)
  switch (e.type) {
    case 'compute':
      if (s.extract !== 'none') return null
      return {
        state: { ...s, extract: 'running', memory: 'extract' },
        note: `extract runs on worker 1 and is about to return its value. So far the value exists only in the memory of that process.`,
      }
    case 'push': {
      if (s.memory !== 'extract') return null
      const out = stored(c)
      if (!out)
        return {
          state: { ...s, extract: 'failed', load: 'upstream_failed', memory: null },
          note: `The value becomes ${size} of JSON. Postgres refuses it: one JSONB string can hold at most 268 MB. extract fails after all its work, and load never runs.`,
        }
      return {
        state: { ...s, extract: 'success', memory: null, ...out },
        note:
          out.object > 0
            ? `The value is larger than the threshold, so the backend writes ${size} of JSON to object storage. The API server stores only the path of that file in the row.`
            : `The value becomes ${size} of JSON. The worker sends it to the API server, which writes it into a row of the table xcom. Then the process of extract ends.`,
      }
    }
    case 'pull':
      if (s.extract !== 'success' || s.load !== 'none' || !s.row) return null
      return {
        state: { ...s, load: 'running', memory: 'load' },
        note:
          s.object > 0
            ? `load starts on worker 2. It gets the row, finds a path of the backend and reads the ${size} file from object storage.`
            : `load starts on worker 2. It asks the API server for the row and turns the JSON back into a Python value: ${size} more on the way out.`,
      }
    case 'finish':
      if (s.memory !== 'load') return null
      return {
        state: { ...s, load: 'success', memory: null },
        note: 'load is done. The row stays in the database until somebody deletes it, for example with airflow db clean.',
      }
    case 'day': {
      if (s.load !== 'success' || s.older > 0) return null
      const state = { ...s, older: RUNS_PER_DAY - 1 }
      const total = databaseBytes(state)
      return {
        state,
        note: `The DAG runs every hour, and every run adds a row. After one day the table xcom has grown by ${formatBytes(total)}. ${
          total > 1e9
            ? 'The scheduler and the UI use this same database, so they get slower too.'
            : state.object > 0
              ? `The other ${formatBytes(objectBytes(state))} are in object storage, away from the scheduler.`
              : 'The database does not notice.'
        }`,
      }
    }
    case 'kill':
      if (!s.memory || s.killed >= 2) return null
      return s.memory === 'extract'
        ? {
            state: { ...s, extract: 'none', memory: null, killed: s.killed + 1 },
            note: 'Worker 1 is killed before the value was stored. The value is lost with its memory, so the retry of extract must compute it again.',
          }
        : {
            state: { ...s, load: 'none', memory: null, killed: s.killed + 1 },
            note: 'Worker 2 is killed. Its copy is lost, but the stored value is not: the retry of load reads it again, and extract does not run again.',
          }
  }
}

const RESULTS = ['The value itself', 'Only a path to a file', 'Nothing, the write fails'] as const

export function xcomMachine(c: XcomConfig) {
  const base: Machine<XcomState, XcomEvent> = {
    initial: {
      extract: 'none',
      load: 'none',
      memory: null,
      row: null,
      older: 0,
      object: 0,
      killed: 0,
    },
    intro:
      'extract and load run on different workers. Follow the return value from one to the other.',
    step: (s, e) => step(c, s, e),
    next: (s) => {
      const type = (['compute', 'push', 'pull', 'finish', 'day'] as const).find((t) =>
        step(c, s, { type: t }),
      )
      return type ? { type } : null
    },
  }
  return predictOnce(base, {
    ask: (s, after) => {
      const next = after({ type: 'push' })
      return s.memory === 'extract' && next
        ? {
            text: `extract returns ${formatBytes(VALUES[c.value].bytes)}. What will its row in the table xcom hold?`,
            options: RESULTS,
            answer: !next.row ? RESULTS[2] : next.object > 0 ? RESULTS[1] : RESULTS[0],
            why: !next.row
              ? 'The value is larger than one JSONB string can be.'
              : next.object > 0
                ? 'This backend keeps values below the threshold in the row and puts larger ones into object storage.'
                : c.backend === 'object'
                  ? 'This value is below the threshold of the backend, so it stays in the row.'
                  : 'The default backend puts every value into the database, small or large.',
          }
        : null
    },
    decides: (e) => e.type === 'push',
    place: 'database',
  })
}

const RETURN: Record<Return, readonly string[]> = {
  path: ['    path = write_to_lake()', '    return path  # one string'],
  ids: ['    ids = changed_merchants()', '    return ids  # about 300'],
  rows: ['    df = read_clicks()', '    return df  # 4 million rows'],
  huge: ['    df = read_clicks()', '    return df  # 40 million rows'],
}

export const code = (value: Return) => [
  '@task',
  'def extract():',
  ...RETURN[value],
  '',
  '@task',
  'def load(value): ...',
  '',
  'load(extract())',
]

export const CONFIG: Record<Backend, readonly string[]> = {
  database: ['# default: no xcom_backend set'],
  object: [
    '[core]',
    'xcom_backend =',
    '  …XComObjectStorageBackend',
    '[common.io]',
    'xcom_objectstorage_path=s3://xcom',
    `xcom_objectstorage_threshold=${THRESHOLD}`,
  ],
}

export function codeLines(e: { type: string } | null): number[] {
  if (e?.type === 'compute') return [2]
  if (e?.type === 'push') return [3]
  return e?.type === 'pull' || e?.type === 'finish' ? [6] : []
}
