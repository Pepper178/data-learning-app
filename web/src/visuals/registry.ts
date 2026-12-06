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
  'pg-page-layout': {
    title: 'One heap page, step by step',
    description:
      'One 8 kB page of the orders table. Three inserts add line pointers and 120-byte tuples; an update writes a new version and leaves a dead one; a row with a 6 kB note keeps a pointer while the note goes to the TOAST table in 2 chunks; vacuum frees the dead tuple and leaves a redirect. Readouts show free space and live and dead tuples.',
  },
  'pg-wal-checkpoint': {
    title: 'WAL, checkpoints and a crash',
    description:
      'Shared buffers, WAL buffers, WAL files and data files during two committed updates with a checkpoint between them, then a crash and recovery that replays the WAL after the checkpoint. A toggle sets synchronous_commit to off, and the last commit is then lost in the crash.',
  },
  'pg-mvcc-snapshots': {
    title: 'Snapshots under two isolation levels',
    description:
      'Two sessions and the row versions of one inventory row, with xmin and xmax. T2 updates and commits while T1 reads. Under Read Committed T1 sees the new value and its own update succeeds; under Repeatable Read T1 keeps seeing the old value and its update fails with a serialization error.',
  },
  'pg-vacuum-horizon': {
    title: 'What an idle transaction does to vacuum',
    description:
      'An inventory table of 2 million rows takes 1 million updates an hour. A slider sets the hours; a toggle opens an idle Repeatable Read transaction at hour 0, holding its snapshot. Without it, vacuum removes each hour of dead tuples and the table stays near 450 MB. With it, the xmin horizon stays at hour 0, vacuum removes nothing and the table grows by 150 MB an hour.',
  },
  'pg-btree-lookup': {
    title: 'A B-tree lookup, page by page',
    description:
      'A lookup of one order id walks a 4-level B-tree on 200 million orders: root, two internal pages and a leaf that gives the row ctid, then one heap page, 5 pages in all. A toggle adds total to the index with INCLUDE; the visibility map then lets an index-only scan skip the heap: 4 index pages and a usually cached visibility-map page.',
  },
  'pg-plan-estimates': {
    title: 'A wrong estimate picks the wrong join',
    description:
      'An EXPLAIN ANALYZE plan joining refunded orders to customers, after a bulk fix marked 2 million orders as refunded. With stale statistics the planner estimates 2,000 rows, picks a nested loop and runs for 140 seconds. After ANALYZE it estimates about 2 million rows, picks a hash join and runs for 11 seconds.',
  },
} satisfies Record<string, VisualEntry>

export type VisualId = keyof typeof registry

export const visualIds = Object.keys(registry) as VisualId[]

export function visualEntry(id: string): VisualEntry | undefined {
  return (registry as Record<string, VisualEntry>)[id]
}
