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
} satisfies Record<VisualId, () => Promise<{ default: ComponentType }>>
