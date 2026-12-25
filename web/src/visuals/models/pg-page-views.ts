// Small models for the Learn steps on pages. Checked against
// https://www.postgresql.org/docs/17/storage-page-layout.html, .../storage-toast.html and
// heaptoast.h (TOAST_TUPLE_THRESHOLD, TOAST_MAX_CHUNK_SIZE) for 8 kB pages.
import type { Machine } from '../kit/sim'

import {
  HEADER_BYTES,
  heap,
  PAGE_BYTES,
  POINTER_BYTES,
  type Fillfactor,
  type HeapState,
} from './pg-page-layout'

// ---------- Whole pages are read ----------

export interface ReadState {
  /** Pages the last query read from the file. */
  read: readonly number[]
  query: 'one' | 'count' | null
}
export type ReadEvent = { type: 'one' } | { type: 'count' }

export const FILE_PAGES = [0, 1, 2, 3] as const
const ROW_PAGE = 2

export const reads: Machine<ReadState, ReadEvent> = {
  initial: { read: [], query: null },
  intro:
    'A small customers table of four pages. Run a query and see how much of the file it needs.',
  step(_s, e) {
    return e.type === 'one'
      ? {
          state: { read: [ROW_PAGE], query: 'one' },
          note: `The index says that customer 70 is on page ${ROW_PAGE}. PostgreSQL loads that whole page, 8 kB, to return one row of 250 bytes.`,
        }
      : {
          state: { read: [...FILE_PAGES], query: 'count' },
          note: 'To count all rows, every page is loaded: 4 × 8 kB. The rows are in no particular order, so no page can be left out.',
        }
  },
  next: () => null,
}

// ---------- What a narrow row costs ----------

export const INT_COLUMNS = [1, 2, 4, 8, 16, 32, 64] as const

export function rowOf(ints: number): { data: number; overhead: number; perPage: number } {
  const data = ints * 4
  // Rows start at a multiple of 8 bytes; the tuple header takes 24, the line pointer 4.
  const padding = (8 - (data % 8)) % 8
  const overhead = HEADER_BYTES + padding + POINTER_BYTES
  return { data, overhead, perPage: Math.floor((PAGE_BYTES - HEADER_BYTES) / (data + overhead)) }
}

// ---------- TOAST ----------

const THRESHOLD = 2032
const CHUNK = 1996
/** Example row: 100 bytes of small columns next to the large value. */
const OTHER = 100
export const VALUE_BYTES = [500, 3_000, 9_000, 30_000, 1_000_000] as const

export interface Toasted {
  /** Bytes of the value kept in the main row. */
  inline: number
  chunks: number
  compressed: boolean
}

/** `ratio` is how much compression saves: 3 for text such as HTML, 1 for a JPEG. */
export function toast(bytes: number, ratio: number): Toasted {
  if (OTHER + bytes <= THRESHOLD) return { inline: bytes, chunks: 0, compressed: false }
  const packed = Math.ceil(bytes / ratio)
  const compressed = ratio > 1
  if (OTHER + packed <= THRESHOLD) return { inline: packed, chunks: 0, compressed }
  return { inline: 18, chunks: Math.ceil(packed / CHUNK), compressed }
}

// ---------- Fillfactor under a load of updates ----------

export type RoundEvent = { type: 'round' }

/** Updates every product of the page once, in order. */
export function rounds(fillfactor: Fillfactor): Machine<HeapState, RoundEvent> {
  const m = heap(fillfactor)
  return {
    initial: m.initial,
    intro: `Fillfactor ${fillfactor}: page 0 holds ${m.initial.pages[0]?.items.length} products. Update each of them once and see which updates stay on the page.`,
    step(s) {
      if (s.updates >= 40) return null
      let now = s
      for (let product = 7; product < s.nextProduct; product++)
        now = m.step(now, { type: 'update', product })?.state ?? now
      const updates = now.updates - s.updates
      const hot = now.hot - s.hot
      return updates === 0
        ? null
        : {
            state: now,
            note: `${updates} updates: ${hot} were HOT, and ${updates - hot} went to another page with a new index entry.`,
          }
    },
    next: () => null,
  }
}
