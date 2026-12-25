// Worked examples of the tuning lesson; sizes and times are examples.
// Broadcast threshold: https://spark.apache.org/docs/latest/sql-performance-tuning.html

export type Symptom = 'skew' | 'spill'

/** Task metrics of one stage, as the Spark UI summarises them. */
export const STAGES: Record<Symptom, { rows: string[][]; says: string }> = {
  skew: {
    rows: [
      ['Duration', '20 s', '9 min'],
      ['Shuffle read', '90 MB', '3 GB'],
      ['Spill (disk)', '0', '2 GB'],
    ],
    says: 'One task is far above the median: the data is uneven.',
  },
  spill: {
    rows: [
      ['Duration', '4 min', '5 min'],
      ['Shuffle read', '2 GB', '2.2 GB'],
      ['Spill (disk)', '1.5 GB', '1.8 GB'],
    ],
    says: 'Every task is large and spills: the tasks are too big.',
  },
}

export const SHUFFLE_GB = 30

export const perTaskMb = (partitions: number) => Math.round((SHUFFLE_GB * 1024) / partitions)

export type Threshold = '-1' | '10MB' | '50MB'

export const SIDES = [
  { table: 'countries', mb: 8 },
  { table: 'products', mb: 30 },
  { table: 'events', mb: 4000 },
] as const

export const sent = (t: Threshold, mb: number) => t !== '-1' && mb <= (t === '10MB' ? 10 : 50)
