// One 8 kB heap page of `orders`, step by step. Sizes are rounded examples: a 24-byte page
// header, 4-byte line pointers and tuples whose size includes the ~24-byte tuple header.
export const PAGE_BYTES = 8192
export const HEADER_BYTES = 24
export const POINTER_BYTES = 4

export type TupleState = 'live' | 'dead'
/** A line pointer that leads to a tuple, or (after pruning) redirects to another slot. */
export interface Slot {
  lp: number
  label: string
  bytes: number
  state: TupleState | 'redirect'
  /** Set for a tuple whose large value lives in TOAST. */
  toast?: boolean
}

export interface PageState {
  slots: readonly Slot[]
  toastChunks: readonly string[]
}

const o1: Slot = { lp: 1, label: 'order 1', bytes: 120, state: 'live' }
const o2: Slot = { lp: 2, label: 'order 2', bytes: 120, state: 'live' }
const o3: Slot = { lp: 3, label: 'order 3', bytes: 120, state: 'live' }
const o2v2: Slot = { lp: 4, label: 'order 2 v2', bytes: 120, state: 'live' }
const o5: Slot = { lp: 5, label: 'order 5', bytes: 140, state: 'live', toast: true }

export const STEPS: readonly PageState[] = [
  { slots: [], toastChunks: [] },
  { slots: [o1, o2, o3], toastChunks: [] },
  { slots: [o1, { ...o2, state: 'dead' }, o3, o2v2], toastChunks: [] },
  { slots: [o1, { ...o2, state: 'dead' }, o3, o2v2, o5], toastChunks: ['chunk 0', 'chunk 1'] },
  {
    slots: [o1, { ...o2, bytes: 0, state: 'redirect' }, o3, o2v2, o5],
    toastChunks: ['chunk 0', 'chunk 1'],
  },
]

export function freeBytes(page: PageState): number {
  const used = page.slots.reduce((n, s) => n + POINTER_BYTES + s.bytes, HEADER_BYTES)
  return PAGE_BYTES - used
}

export function count(page: PageState, state: Slot['state']): number {
  return page.slots.filter((s) => s.state === state).length
}

export function formatBytes(n: number): string {
  return `${n.toLocaleString('en-US')} B`
}

export const CAPTIONS = [
  `An empty page: a ${HEADER_BYTES}-byte header and ${formatBytes(freeBytes(STEPS[0] as PageState))} free.`,
  'Insert 3 orders. Each gets a line pointer near the start and a 120-byte tuple packed from the end. Their ctids are (0,1), (0,2) and (0,3).',
  'UPDATE order 2. The old tuple gets an xmax and is dead once that transaction commits; the new version is written at (0,4). Same page, no indexed column changed: a HOT update.',
  'Insert order 5 with a 6 kB JSON note. The row is too big, so the note is compressed; still over 2 kB, it moves to the TOAST table in 2 chunks. The page holds a 140-byte tuple with a pointer.',
  'VACUUM removes the dead tuple and frees its 120 bytes. Its line pointer stays as a redirect to (0,4), so indexes that point at (0,2) still find order 2.',
] as const
