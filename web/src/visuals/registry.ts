// Every visual and diagram a lesson can name, by id, with its text alternative.
// Plain data on purpose: scripts/content-check imports this file in Node to check
// `visual:` and `diagram:` ids. The components are mapped in loaders.ts.

export interface VisualEntry {
  title: string
  /** Text alternative: what the visual shows, for screen readers and as a fallback. */
  description: string
  /** True for stand-ins that a later task replaces with the real visual. */
  placeholder?: boolean
}

export const registry = {
  'spark-shuffle': {
    title: 'A shuffle, step by step',
    description:
      'Four map tasks hold 24 orders from four countries. Each map task counts its own orders per country, the partial counts are shuffled by hash(country) to three reduce tasks, and each reduce task adds up the countries it owns.',
  },
  'spark-skew-sim': {
    title: 'Skew and the AQE skew join',
    description:
      'A join over 200 shuffle partitions. A slider sets the share of rows on the hottest key; the task that holds that key grows until it sets the stage time. Turning on the AQE skew join splits that task into four.',
  },
  'parquet-explorer': {
    title: 'How a Parquet reader skips most of a file',
    description:
      'A 1,000,000-row orders file with 10 row groups of 4 column chunks and a footer. Step through how a reader finds the footer, uses each row group’s min and max to skip row groups, and reads only the column chunks a query needs. Sorted and random row order can be compared.',
  },
  'spark-partitions-tasks': {
    title: 'Partitions and tasks',
    description: 'Four partitions of a DataFrame, each read by its own task.',
    placeholder: true,
  },
  'spark-stage-shuffle': {
    title: 'A shuffle starts a new stage',
    description:
      'Stage 1 scans, filters and adds columns with no data movement; a shuffle then feeds stage 2, which has 200 partitions by default.',
    placeholder: true,
  },
  'spark-skew-task-bars': {
    title: 'Shuffle read per task',
    description:
      'Shuffle read per task in one example stage: task 0 reads 6.2 GB while tasks 1 to 3 read about 40 MB each.',
    placeholder: true,
  },
  'spark-salting': {
    title: 'Salting a hot key',
    description:
      'A slider sets the number of salt buckets N: the hot key on the big side splits into N parts, and the small side gets one copy per salt value.',
    placeholder: true,
  },
} satisfies Record<string, VisualEntry>

export type VisualId = keyof typeof registry

export const visualIds = Object.keys(registry) as VisualId[]

export function visualEntry(id: string): VisualEntry | undefined {
  return (registry as Record<string, VisualEntry>)[id]
}
