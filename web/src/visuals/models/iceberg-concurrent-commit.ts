// Job A compacts the 5 Dec files of orders. Job B commits first. Both started from
// snapshot 10. When A tries to swap the pointer it has moved, so A re-reads and checks
// whether B's commit conflicts with its own.
export type Other = 'append' | 'delete-other' | 'delete-same'

export const LABELS: Record<Other, string> = {
  append: 'B appends 6 Dec rows',
  'delete-other': 'B deletes rows in 1 Dec files',
  'delete-same': 'B deletes rows in 5 Dec files',
}

export function captions(other: Other): string[] {
  const conflict = other === 'delete-same'
  return [
    'A (compaction of 5 Dec) and B both read snapshot 10 and prepare their commits.',
    `B commits first: ${LABELS[other]}. The pointer moves to snapshot 11.`,
    'A asks the catalog to swap from snapshot 10. The pointer has moved, so the swap is refused.',
    conflict
      ? 'A re-reads snapshot 11: B removed rows from files A rewrote. That conflicts, so A fails with ValidationException.'
      : 'A re-reads snapshot 11: B touched none of the files A rewrote. No conflict, so A retries on top of it.',
    conflict
      ? 'The table has B’s delete. Rerun the compaction; it will start from snapshot 11.'
      : 'A commits snapshot 12, which holds both changes.',
  ]
}

export function outcome(other: Other, step: number): string {
  if (step < 3) return 'pending'
  return other === 'delete-same' ? 'A fails' : 'both commit'
}
