import type { ComponentType } from 'react'

import type { VisualId } from './registry'

/** One lazy chunk per visual. `satisfies` makes the keys match the registry exactly. */
export const loaders = {
  'spark-shuffle': () => import('./spark-shuffle.tsx'),
  'spark-skew-sim': () => import('./spark-skew-sim.tsx'),
  'parquet-explorer': () => import('./parquet-explorer.tsx'),
  'spark-partitions-tasks': () => import('./spark-partitions-tasks.tsx'),
  'spark-stage-shuffle': () => import('./spark-stage-shuffle.tsx'),
  'spark-skew-task-bars': () => import('./spark-skew-task-bars.tsx'),
  'spark-salting': () => import('./spark-salting.tsx'),
  'pg-page-layout': () => import('./pg-page-layout.tsx'),
  'pg-wal-checkpoint': () => import('./pg-wal-checkpoint.tsx'),
  'pg-mvcc-snapshots': () => import('./pg-mvcc-snapshots.tsx'),
  'pg-vacuum-horizon': () => import('./pg-vacuum-horizon.tsx'),
  'pg-btree-lookup': () => import('./pg-btree-lookup.tsx'),
  'pg-plan-estimates': () => import('./pg-plan-estimates.tsx'),
  'spark-job-dag': () => import('./spark-job-dag.tsx'),
  'spark-catalyst-pushdown': () => import('./spark-catalyst-pushdown.tsx'),
  'spark-partition-sizing': () => import('./spark-partition-sizing.tsx'),
  'spark-join-strategy': () => import('./spark-join-strategy.tsx'),
  'spark-memory-spill': () => import('./spark-memory-spill.tsx'),
  'airflow-task-lifecycle': () => import('./airflow-task-lifecycle.tsx'),
  'airflow-data-intervals': () => import('./airflow-data-intervals.tsx'),
  'airflow-idempotent-rerun': () => import('./airflow-idempotent-rerun.tsx'),
  'airflow-trigger-rules': () => import('./airflow-trigger-rules.tsx'),
  'airflow-xcom-size': () => import('./airflow-xcom-size.tsx'),
  'airflow-sensor-slots': () => import('./airflow-sensor-slots.tsx'),
  'airflow-pool-slots': () => import('./airflow-pool-slots.tsx'),
  'spark-small-files': () => import('./spark-small-files.tsx'),
  'spark-watermark': () => import('./spark-watermark.tsx'),
} satisfies Record<VisualId, () => Promise<{ default: ComponentType }>>
