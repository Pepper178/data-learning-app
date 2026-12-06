// Two sessions and one inventory row (product 7). T1 reads, T2 (xid 201) sells one unit and
// commits, then T1 sells one unit too. The isolation level decides what T1 sees and does.
export type Isolation = 'read-committed' | 'repeatable-read'

export interface Version {
  name: string
  qty: number
  xmin: string
  xmax?: string
  /** The xmin or xmax transaction is still running. */
  pending?: boolean
}

export interface MvccState {
  versions: readonly Version[]
  /** What T1's last statement returned, or its error. */
  t1Result: string
  t1Error?: boolean
  /** Which snapshot T1's last statement used. */
  snapshot: string
}

const v1: Version = { name: 'v1', qty: 10, xmin: '100' }

export function mvccState(step: number, iso: Isolation): MvccState {
  const rc = iso === 'read-committed'
  switch (step) {
    case 0:
      return { versions: [v1], t1Result: 'qty = 10', snapshot: 'taken now' }
    case 1:
      return {
        versions: [
          { ...v1, xmax: '201', pending: true },
          { name: 'v2', qty: 9, xmin: '201', pending: true },
        ],
        t1Result: 'qty = 10',
        snapshot: rc ? 'new, 201 still running' : 'from the first statement',
      }
    case 2:
      return {
        versions: [
          { ...v1, xmax: '201' },
          { name: 'v2', qty: 9, xmin: '201' },
        ],
        t1Result: rc ? 'qty = 9' : 'qty = 10',
        snapshot: rc ? 'new, 201 committed' : 'from the first statement',
      }
    default:
      return rc
        ? {
            versions: [
              { ...v1, xmax: '201' },
              { name: 'v2', qty: 9, xmin: '201', xmax: '202', pending: true },
              { name: 'v3', qty: 8, xmin: '202', pending: true },
            ],
            t1Result: 'UPDATE 1 · qty = 8',
            snapshot: 'new, for the UPDATE',
          }
        : {
            versions: [
              { ...v1, xmax: '201' },
              { name: 'v2', qty: 9, xmin: '201' },
            ],
            t1Result: 'ERROR: could not serialize access due to concurrent update',
            t1Error: true,
            snapshot: 'from the first statement',
          }
  }
}

/** Which version T1's snapshot sees at this step (by name). */
export function visibleToT1(step: number, iso: Isolation): string {
  if (step === 0 || step === 1) return 'v1'
  if (step === 2) return iso === 'read-committed' ? 'v2' : 'v1'
  return iso === 'read-committed' ? 'v3' : 'v1'
}

export function captions(iso: Isolation): string[] {
  const rc = iso === 'read-committed'
  return [
    `T1 begins (${rc ? 'Read Committed' : 'Repeatable Read'}) and reads product 7: qty = 10. The only version has xmin 100, a committed transaction.`,
    'T2 (xid 201) runs UPDATE qty = qty - 1. v1 gets xmax 201 and v2 is written with xmin 201. T1 reads again: 201 is still running, so T1 still sees v1.',
    rc
      ? 'T2 commits. T1 reads again with a new snapshot for this statement, so it now sees v2: qty = 9.'
      : 'T2 commits. T1 reads again with the snapshot from its first statement, where 201 had not committed: still qty = 10.',
    rc
      ? 'T1 runs UPDATE qty = qty - 1 with a new snapshot that sees v2, and writes v3 (xid 202): qty = 8. Both sales count.'
      : 'T1 runs UPDATE qty = qty - 1. Its snapshot sees v1, but v1 was updated by a transaction that committed after the snapshot. PostgreSQL refuses: retry the whole transaction.',
  ]
}
