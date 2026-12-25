// What an Auto Loader stream keeps between runs, and what a new column does to it. Checked
// against https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/schema
// (_schemas in the schema location, evolution modes, the rescued data column),
// https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/ (found files in
// RocksDB in the checkpoint, exactly once) and
// https://docs.databricks.com/aws/en/data-engineering/schema-evolution (the schema of Auto Loader
// and the schema of the Delta table are two things; the table needs mergeSchema or DDL).
//
// Simplified: three files with one order each, one micro-batch per run, and columns inferred as
// strings.
import type { Machine } from '../kit/sim'
import { predictOnce } from './predict-once'

export type Mode = 'addNewColumns' | 'rescue' | 'failOnNewColumns' | 'none'
export interface OrderFile {
  name: string
  row: Readonly<Record<string, string>>
}
const FILES: readonly OrderFile[] = [
  { name: '1.json', row: { order_id: '1', amount: '20' } },
  { name: '2.json', row: { order_id: '2', amount: '35', coupon: 'TET' } },
  { name: '3.json', row: { order_id: '3', amount: '15', coupon: 'VIP' } },
]

export interface LoaderState {
  mode: Mode
  folder: readonly string[]
  landed: number
  /** Files the checkpoint lists as loaded. */
  loaded: readonly string[]
  /** Every version of the schema that was saved; the last one is used. */
  schemas: readonly (readonly string[])[]
  /** mergeSchema on the write. */
  merge: boolean
  /** Columns of the bronze table; empty until the first load creates it. */
  columns: readonly string[]
  rows: readonly OrderFile[]
  /** null: the stream is fine. */
  stopped: 'saved' | 'refused' | 'table' | null
  failures: number
}
export type LoaderEvent =
  { type: 'land' } | { type: 'run' } | { type: 'merge' } | { type: 'schema' } | { type: 'remove' }

const BASE = ['order_id', 'amount']
export const schemaOf = (s: LoaderState): readonly string[] => s.schemas.at(-1) ?? []
const fileOf = (name: string) => FILES.find((f) => f.name === name)
export const waiting = (s: LoaderState): OrderFile[] =>
  s.folder.flatMap((n) => {
    const f = fileOf(n)
    return f && !s.loaded.includes(n) ? [f] : []
  })
export const unknown = (columns: readonly string[], f: OrderFile) =>
  Object.keys(f.row).filter((c) => !columns.includes(c))

/** The rescued data column of a row; null when everything fitted. */
export function rescued(s: LoaderState, f: OrderFile): string | null {
  if (!s.columns.includes('_rescued_data')) return null
  const lost = unknown(s.columns, f)
  if (lost.length === 0) return null
  return JSON.stringify({
    ...Object.fromEntries(lost.map((c) => [c, f.row[c]])),
    _file_path: `.../${f.name}`,
  })
}

/** Loaded files whose coupon is nowhere in the table. */
export const lostCoupon = (s: LoaderState) =>
  s.rows.filter((f) => f.row.coupon && !s.columns.includes('coupon') && !rescued(s, f)).length

function process(s: LoaderState) {
  const files = waiting(s)
  if (files.length === 0)
    return s.loaded.length === 0
      ? null
      : {
          state: { ...s, stopped: null },
          note: 'The checkpoint lists every file in the folder, so there is nothing to load.',
        }
  const schema = schemaOf(s)
  const fresh = [...new Set(files.flatMap((f) => unknown(schema, f)))]
  const names = files.map((f) => f.name).join(' and ')
  const bringing = files.filter((f) => unknown(schema, f).length > 0)
  const have = `${bringing.map((f) => f.name).join(' and ')} ${bringing.length === 1 ? 'has' : 'have'}`
  if (fresh.length > 0 && s.mode === 'addNewColumns')
    return {
      state: {
        ...s,
        schemas: [...s.schemas, [...schema, ...fresh]],
        stopped: 'saved' as const,
        failures: s.failures + 1,
      },
      note: `${have} a column the schema does not know. Auto Loader first saves a new schema version with coupon, then stops with UnknownFieldException. ${files.length === 1 ? 'The file is' : 'The files of this run are'} not loaded yet.`,
    }
  if (fresh.length > 0 && s.mode === 'failOnNewColumns')
    return {
      state: { ...s, stopped: 'refused' as const, failures: s.failures + 1 },
      note:
        s.stopped !== 'refused'
          ? `${have} a new column, and the stream stops. The schema is not changed, so a restart will meet the same file again.`
          : 'The restart fails on the same file. Nothing changes until someone adds the column to the schema or removes the file.',
    }
  if (
    schema.includes('coupon') &&
    s.columns.length > 0 &&
    !s.columns.includes('coupon') &&
    !s.merge
  )
    return {
      state: { ...s, stopped: 'table' as const, failures: s.failures + 1 },
      note: 'Auto Loader knows coupon now, but the bronze table has no such column. Without mergeSchema on the write, the write fails.',
    }
  const columns = [
    ...schema.filter((c) => c !== '_rescued_data'),
    ...(s.mode === 'none' ? [] : ['_rescued_data']),
  ]
  const next: LoaderState = {
    ...s,
    columns,
    rows: [...s.rows, ...files],
    loaded: [...s.loaded, ...files.map((f) => f.name)],
    stopped: null,
  }
  const grew = s.columns.length > 0 && columns.length > s.columns.length
  return {
    state: next,
    note:
      `${names} ${files.length === 1 ? 'is' : 'are'} loaded and recorded in the checkpoint.` +
      (grew
        ? ' The table gets a coupon column, and older rows show NULL there.'
        : fresh.length === 0
          ? ''
          : s.mode === 'rescue'
            ? ' The schema does not change. The value of coupon goes to _rescued_data, with the file path.'
            : ' coupon is ignored, and nothing says that it was there.'),
  }
}

function step(s: LoaderState, event: LoaderEvent) {
  switch (event.type) {
    case 'land': {
      const f = FILES[s.landed]
      if (!f) return null
      return {
        state: { ...s, landed: s.landed + 1, folder: [...s.folder, f.name] },
        note: `${f.name} lands with ${Object.keys(f.row).join(', ')}.${f.row.coupon && !schemaOf(s).includes('coupon') ? ' coupon is new.' : ''}`,
      }
    }
    case 'run':
      return process(s)
    case 'merge':
      return {
        state: { ...s, merge: !s.merge },
        note: s.merge
          ? 'The write no longer has mergeSchema. The table will refuse a column it does not have.'
          : 'The write has mergeSchema again: the table may get new columns.',
      }
    case 'schema':
      if (s.mode === 'addNewColumns' || s.mode === 'rescue' || schemaOf(s).includes('coupon'))
        return null
      return {
        state: { ...s, schemas: [...s.schemas, [...schemaOf(s), 'coupon']] },
        note: `Someone adds coupon to the schema in the code.${s.rows.some((f) => f.row.coupon) ? ' Files that are loaded already are not read again.' : ''}`,
      }
    case 'remove': {
      const bad = waiting(s).filter((f) => unknown(schemaOf(s), f).length > 0)
      if (s.stopped !== 'refused' || bad.length === 0) return null
      return {
        state: {
          ...s,
          folder: s.folder.filter((n) => !bad.some((f) => f.name === n)),
          stopped: null,
        },
        note: `${bad.map((f) => f.name).join(' and ')} ${bad.length === 1 ? 'is' : 'are'} moved out of the folder. The stream can go on, but its orders are missing.`,
      }
    }
  }
}

const ANSWERS = {
  saved: 'It stops and saves coupon',
  refused: 'It stops and saves nothing',
  rescued: 'It goes on, coupon is kept aside',
  lost: 'It goes on, coupon is lost',
} as const

const machineOf = (mode: Mode) =>
  predictOnce<LoaderState, LoaderEvent>(
    {
      initial: {
        mode,
        folder: [],
        landed: 0,
        loaded: [],
        schemas: [BASE],
        merge: true,
        columns: [],
        rows: [],
        stopped: null,
        failures: 0,
      },
      intro:
        mode === 'none'
          ? 'You give the schema in the code: order_id and amount. Step forward to land the first file.'
          : 'From earlier samples, Auto Loader has inferred order_id and amount and saved them. Step forward to land the first file.',
      step,
      next: (s): LoaderEvent | null => {
        if (s.stopped === 'table') return s.merge ? { type: 'run' } : { type: 'merge' }
        if (s.stopped === 'refused' && s.failures > 1 && waiting(s).length > 0)
          return waiting(s).some((f) => unknown(schemaOf(s), f).length > 0) ? null : { type: 'run' }
        if (waiting(s).length > 0) return { type: 'run' }
        return s.landed < FILES.length ? { type: 'land' } : null
      },
    },
    {
      place: 'stream',
      ask: (s, after) => {
        if (s.stopped || s.rows.length === 0) return null
        const bringing = waiting(s).filter((f) => unknown(schemaOf(s), f).length > 0)
        if (bringing.length === 0) return null
        const next = after({ type: 'run' })
        if (!next) return null
        return {
          text: `the mode is ${s.mode}. What does the stream do with ${bringing.map((f) => f.name).join(' and ')}?`,
          options: Object.values(ANSWERS),
          answer:
            next.stopped === 'saved'
              ? ANSWERS.saved
              : next.stopped
                ? ANSWERS.refused
                : lostCoupon(next) > 0
                  ? ANSWERS.lost
                  : ANSWERS.rescued,
          why: {
            addNewColumns: 'The stop is planned: the restart uses the new schema version.',
            rescue: 'The schema is fixed, and _rescued_data takes what does not fit.',
            failOnNewColumns: 'A person has to decide first.',
            none: 'Your schema is the whole truth in this mode, and there is no rescued column.',
          }[s.mode],
        }
      },
      decides: (event) => event.type === 'run',
    },
  )

export const MACHINES: Record<Mode, ReturnType<typeof machineOf>> = {
  addNewColumns: machineOf('addNewColumns'),
  rescue: machineOf('rescue'),
  failOnNewColumns: machineOf('failOnNewColumns'),
  none: machineOf('none'),
}

export function code(s: LoaderState): string[] {
  const hint = s.mode === 'failOnNewColumns' && s.schemas.length > 1
  return [
    ...(s.mode === 'none'
      ? [
          'ddl = """order_id STRING,',
          `  amount STRING${schemaOf(s).includes('coupon') ? ', coupon STRING' : ''}"""`,
        ]
      : []),
    'opts = {',
    ' "cloudFiles.format": "json",',
    ...(s.mode === 'none' ? [] : [' "cloudFiles.schemaLocation": p,']),
    ...(hint ? [' "cloudFiles.schemaHints":', '   "coupon STRING",'] : []),
    ' "cloudFiles.schemaEvolutionMode":',
    `   "${s.mode}"}`,
    '(spark.readStream',
    '  .format("cloudFiles")',
    '  .options(**opts)',
    ...(s.mode === 'none' ? ['  .schema(ddl)'] : []),
    '  .load(src)',
    '  .writeStream',
    ...(s.merge ? ['  .option("mergeSchema", "true")'] : []),
    '  .option("checkpointLocation", p)',
    '  .trigger(availableNow=True)',
    '  .toTable("main.bronze.orders"))',
  ]
}

/** Learn step 1: each file once, also when a run fails. */
export interface OnceState {
  folder: number
  loaded: number
}
export type OnceEvent = { type: 'land' } | { type: 'run' } | { type: 'fail' }
export const ONCE: Machine<OnceState, OnceEvent> = {
  initial: { folder: 3, loaded: 0 },
  intro:
    'Three files wait, and the checkpoint is empty. Start a run, let one fail, land more files.',
  step: (s, event) => {
    const fresh = s.folder - s.loaded
    if (event.type === 'land')
      return s.folder >= 7
        ? null
        : { state: { ...s, folder: s.folder + 2 }, note: 'Two more files land in the folder.' }
    if (event.type === 'fail')
      return fresh === 0
        ? null
        : {
            state: s,
            note: `The run dies while it reads ${fresh} files. They are not marked as loaded, and the table has none of their rows.`,
          }
    return {
      state: { ...s, loaded: s.folder },
      note:
        fresh === 0
          ? 'Every file is marked as loaded. The run loads nothing and stops.'
          : `The run loads the ${fresh} new files, marks them in the checkpoint and stops.`,
    }
  },
  next: () => null,
}

/** Learn step 2: what each detection mode has to look at to find the new files. */
export const looked = (mode: 'listing' | 'events', inFolder: number, fresh: number) =>
  mode === 'listing' ? inFolder + fresh : fresh

/** Learn step 3: the types Auto Loader gives one record. */
export type Infer = 'default' | 'types' | 'hints'
const SENT = { order_id: 7, qty: 2, order_ts: '2026-12-17 09:00' }
export function inferred(infer: Infer, badQty: boolean) {
  const qtyType = infer === 'types' ? 'BIGINT' : infer === 'hints' ? 'INT' : 'STRING'
  const qty = badQty ? 'two' : String(SENT.qty)
  const fits = qtyType === 'STRING' || !badQty
  return {
    json: [
      '{',
      '  "order_id": 7,',
      `  "qty": ${badQty ? '"two"' : '2'},`,
      `  "order_ts": "${SENT.order_ts}"`,
      '}',
    ],
    rows: [
      ['order_id', infer === 'types' ? 'BIGINT' : 'STRING', String(SENT.order_id)],
      ['qty', qtyType, fits ? qty : 'NULL'],
      ['order_ts', 'STRING', SENT.order_ts],
      ['_rescued_data', 'STRING', fits ? 'NULL' : '{"qty": "two", ...}'],
    ],
    fits,
  }
}

/** Learn step 4: a nightly task at 02:00 meets a new column. Example times. */
export const RETRY = {
  none: {
    attempts: ['02:00 run stops at gift_note'],
    ready: '09:10',
    by: 'nobody looks at the job before 09:00',
  },
  two: {
    attempts: ['02:00 run stops at gift_note', '02:03 retry 1 loads the file'],
    ready: '02:05',
    by: 'the job tries again by itself',
  },
} as const
