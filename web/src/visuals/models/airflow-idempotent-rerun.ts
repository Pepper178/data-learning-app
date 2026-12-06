// The payments_daily load for one day (1,200 payments), run once, then cleared and run
// again. Three ways to write it. Counts are an example.
export type Write = 'append' | 'delete-insert' | 'transaction'
export const DAY_ROWS = 1_200

export const CODE: Record<Write, string> = {
  append: "INSERT INTO payments_daily SELECT … WHERE day = '{{ ds }}'",
  'delete-insert':
    "DELETE FROM payments_daily WHERE day = '{{ ds }}';  -- commits\nINSERT INTO payments_daily SELECT … WHERE day = '{{ ds }}';",
  transaction:
    "BEGIN;\nDELETE FROM payments_daily WHERE day = '{{ ds }}';\nINSERT INTO payments_daily SELECT … WHERE day = '{{ ds }}';\nCOMMIT;",
}

export const CAPTIONS = [
  'Before the first run: the day is empty.',
  'The first run loads 1,200 payments.',
  'Someone clears the task. The rerun is halfway: what do readers see now?',
  'The rerun has finished.',
]

/** Rows readers see for the day at each step. */
export function visible(w: Write, step: number): number {
  if (step === 0) return 0
  if (step === 1) return DAY_ROWS
  if (step === 2) return w === 'delete-insert' ? 0 : DAY_ROWS
  return w === 'append' ? 2 * DAY_ROWS : DAY_ROWS
}

export function note(w: Write, step: number): string {
  if (step < 2) return 'All three writes give the same result on the first run.'
  if (w === 'append')
    return step === 2
      ? 'The rerun is adding rows; readers still see the old 1,200.'
      : 'The rerun appended the same rows again: 2,400 rows, revenue doubled.'
  if (w === 'delete-insert')
    return step === 2
      ? 'The delete has committed and the insert is still running: readers see an empty day.'
      : 'The day is right again, but readers saw it empty during the rerun.'
  return step === 2
    ? 'Inside the transaction nothing is visible yet: readers keep the old 1,200 rows.'
    : 'The commit swaps old rows for new in one step: 1,200 rows, never empty, never doubled.'
}
