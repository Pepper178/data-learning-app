// Three MinIO members, then the second one is deleted and recreated.
export type Kind = 'deployment' | 'statefulset'

export interface Member {
  name: string
  volume: string
  data: string
}

const DEPLOY: Member[] = [
  { name: 'minio-6c9f-k2xq', volume: 'emptyDir', data: 'part A' },
  { name: 'minio-6c9f-p8wd', volume: 'emptyDir', data: 'part B' },
  { name: 'minio-6c9f-t4mz', volume: 'emptyDir', data: 'part C' },
]
const STS: Member[] = [
  { name: 'minio-0', volume: 'data-minio-0', data: 'part A' },
  { name: 'minio-1', volume: 'data-minio-1', data: 'part B' },
  { name: 'minio-2', volume: 'data-minio-2', data: 'part C' },
]

export const CAPTIONS = [
  'Three members, each holding part of the data.',
  'The second member is deleted (a crash, a drain, an upgrade).',
  'Its controller creates a replacement. What name and data does it get?',
]

export function members(kind: Kind, step: number): Member[] {
  const base = kind === 'deployment' ? DEPLOY : STS
  if (step === 0) return base
  const [a, , c] = base as [Member, Member, Member]
  if (step === 1) return [a, c]
  const back: Member =
    kind === 'deployment'
      ? { name: 'minio-6c9f-w7rn', volume: 'emptyDir (new)', data: 'empty' }
      : { name: 'minio-1', volume: 'data-minio-1', data: 'part B' }
  return [a, back, c]
}
