// Three ways to remove duplicates. distinct() drops only rows that are equal in every column;
// dropDuplicates(["order_id"]) keeps one row per key, but which one is not guaranteed; a
// row_number() window ordered by updated_at keeps the latest row per key on purpose.
export type Method = 'distinct' | 'dropDuplicates' | 'window'

export interface Row {
  order: string
  at: string
  status: string
}

export const EVENTS: Row[] = [
  { order: 'o1', at: '09:00', status: 'new' },
  { order: 'o1', at: '09:05', status: 'paid' },
  { order: 'o1', at: '09:05', status: 'paid' },
  { order: 'o2', at: '10:00', status: 'new' },
]

export interface Outcome {
  rows: Row[]
  o1Status: string
  why: string
}

export function code(m: Method): string[] {
  if (m === 'distinct') return ['latest = events.distinct()']
  if (m === 'dropDuplicates') return ['latest = events.dropDuplicates(', '    ["order_id"])']
  return [
    'w = (Window',
    '  .partitionBy("order_id")',
    '  .orderBy(F.desc("updated_at")))',
    'latest = (events.withColumn(',
    '    "rn", F.row_number().over(w))',
    '  .filter("rn = 1").drop("rn"))',
  ]
}

export function outcome(m: Method): Outcome {
  if (m === 'distinct')
    return {
      rows: [EVENTS[0], EVENTS[1], EVENTS[3]].filter((r): r is Row => r !== undefined),
      o1Status: 'new and paid',
      why: 'Only the exact copy is removed; o1 still has two rows, new and paid',
    }
  if (m === 'dropDuplicates')
    return {
      rows: [{ order: 'o1', at: '09:00 or 09:05', status: 'new or paid' }, EVENTS[3]].filter(
        (r): r is Row => r !== undefined,
      ),
      o1Status: 'any one row',
      why: 'One row per order_id is kept, but Spark does not promise which: o1 may keep new or paid',
    }
  return {
    rows: [EVENTS[1], EVENTS[3]].filter((r): r is Row => r !== undefined),
    o1Status: 'paid (latest)',
    why: 'Rows are numbered per order from the newest; keeping rn = 1 keeps o1 paid every time',
  }
}
