// Daily updates of 2,000 orders rows that sit in 120 of the table's data files (512 MB
// each). Copy-on-write rewrites those files; merge-on-read writes delete files that every
// scan must merge until compaction. Numbers are an example.
export type Mode = 'cow' | 'mor'
export const FILES_TOUCHED = 120
const FILE_MB = 512
const BASE_SCAN_S = 100
const SCAN_S_PER_DELETE_FILE = 0.25

export interface Day {
  writtenMb: number
  deleteFiles: number
  scanSeconds: number
}

export function after(mode: Mode, days: number, compactEvery: number | null): Day {
  if (mode === 'cow')
    return { writtenMb: FILES_TOUCHED * FILE_MB, deleteFiles: 0, scanSeconds: BASE_SCAN_S }
  const sinceCompaction = compactEvery ? days % compactEvery : days
  const deleteFiles = sinceCompaction * FILES_TOUCHED
  return {
    writtenMb: 6,
    deleteFiles,
    scanSeconds: Math.round(BASE_SCAN_S + deleteFiles * SCAN_S_PER_DELETE_FILE),
  }
}

export function formatMb(mb: number): string {
  return mb >= 1_024 ? `${(mb / 1_024).toFixed(0)} GB` : `${mb} MB`
}
