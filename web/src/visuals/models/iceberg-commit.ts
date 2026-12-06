// An append to orders, step by step. Before it, the catalog points at v3.metadata.json
// (snapshot 3, 2,400 data files). The append writes 40 data files, then metadata, and
// becomes visible only when the catalog swaps its pointer to v4.metadata.json.
export interface CommitStep {
  written: string[]
  pointer: string
  visibleFiles: number
}

const FILES_BEFORE = 2_400
const NEW_FILES = 40

const WRITTEN = [
  '40 data files (Parquet)',
  'manifest-7.avro: the 40 files with partitions and stats',
  'snap-4.avro: manifest list for snapshot 4',
  'v4.metadata.json: schema, specs, snapshots 1–4',
]

export const CAPTIONS = [
  'The catalog points at v3.metadata.json. Readers see snapshot 3: 2,400 data files.',
  'The writer writes 40 new data files. No metadata names them, so readers do not see them.',
  'It writes a manifest listing the 40 files, their partition values and column min and max.',
  'It writes a manifest list for snapshot 4: the old manifests plus the new one.',
  'It writes v4.metadata.json, which adds snapshot 4. Still nothing is visible.',
  'The catalog swaps the pointer from v3 to v4, only if it still pointed at v3. Now all 40 files appear at once.',
]

export function at(step: number): CommitStep {
  const written = WRITTEN.slice(0, Math.min(step, WRITTEN.length))
  const swapped = step >= CAPTIONS.length - 1
  return {
    written,
    pointer: swapped ? 'v4.metadata.json' : 'v3.metadata.json',
    visibleFiles: FILES_BEFORE + (swapped ? NEW_FILES : 0),
  }
}
