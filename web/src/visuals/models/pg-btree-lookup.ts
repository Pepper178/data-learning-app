// SELECT total FROM orders WHERE id = 42000017, on 200 million orders. The primary-key B-tree
// has 4 levels: a root, two internal levels and the leaves. Numbers are rounded examples.
export const KEY = '42,000,017'
export const CTID = '(2100000,17)'

export interface Level {
  name: string
  /** What this page holds that matters for the search. */
  content: string
  kind: 'index' | 'heap' | 'vm'
}

export const INDEX_LEVELS: readonly Level[] = [
  { name: 'Root page', content: '30 M ≤ id < 60 M → child 2', kind: 'index' },
  { name: 'Internal page', content: '41.9 M ≤ id < 42.1 M → child 141', kind: 'index' },
  { name: 'Internal page', content: '41.99990 M ≤ id < 42.00020 M → leaf 77', kind: 'index' },
  { name: 'Leaf page', content: `id ${KEY} → ctid ${CTID}`, kind: 'index' },
]

export const STEP_COUNT = 6

export function lastLevel(covering: boolean): Level {
  return covering
    ? { name: 'Visibility map', content: 'heap page 2100000 is all-visible → skip it', kind: 'vm' }
    : { name: 'Heap page 2100000', content: `line pointer 17 → total = 129.90`, kind: 'heap' }
}

export function pagesRead(step: number, covering: boolean): { index: number; heap: number } {
  return {
    index: Math.min(step, INDEX_LEVELS.length),
    heap: step >= 5 && !covering ? 1 : 0,
  }
}

export function planNode(covering: boolean): string {
  return covering ? 'Index Only Scan' : 'Index Scan'
}

export function captions(covering: boolean): string[] {
  return [
    `The query looks up one order by primary key. ${planNode(covering)} on orders_pkey${covering ? ', which INCLUDEs total' : ''}.`,
    'Read the root page. Its keys split the id range; follow the child whose range holds the key.',
    'Read an internal page one level down, and again pick the child whose range holds the key.',
    'Read the last internal level. Each level narrows the range by a factor of a few hundred.',
    covering
      ? `Read the leaf. It holds ${KEY} with its ctid and, thanks to INCLUDE, the total as well.`
      : `Read the leaf. It holds the key ${KEY} and the ctid ${CTID} of the row.`,
    covering
      ? 'Check the visibility map: the heap page is all-visible, so total comes from the index. EXPLAIN shows Heap Fetches: 0. 4 index pages and a (usually cached) visibility-map page, no heap page.'
      : 'Read heap page 2100000 and take line pointer 17: the row, with total and a visibility check. 5 pages in all.',
  ]
}
