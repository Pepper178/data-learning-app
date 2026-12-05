export const PARTITIONS = 200
/** Seconds for a task that reads every row: the model's scale (example numbers). */
const FULL_SECONDS = 1200
/** Below this share the hot partition is not skewed enough for AQE to split it. */
export const SPLIT_THRESHOLD = 0.05
export const SPLIT_INTO = 4

export interface SimTask {
  name: string
  share: number
  seconds: number
  hot: boolean
}

export function seconds(share: number): number {
  return Math.max(1, Math.round(share * FULL_SECONDS))
}

export function formatSeconds(s: number): string {
  return s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`
}

/**
 * Tasks to show for a hot-key share (0–1). The hot key lands in task 0; the rest is
 * spread evenly over the other 199. With the AQE skew join on, task 0 is split.
 */
export function simulate(
  hotShare: number,
  aqe: boolean,
): { tasks: SimTask[]; stage: number; split: boolean } {
  const rest = (1 - hotShare) / (PARTITIONS - 1)
  const split = aqe && hotShare > SPLIT_THRESHOLD
  const skewed = hotShare > SPLIT_THRESHOLD
  const hotTasks: SimTask[] = split
    ? Array.from({ length: SPLIT_INTO }, (_, i) => ({
        name: `Task 0${'abcd'[i] ?? ''}`,
        share: hotShare / SPLIT_INTO,
        seconds: seconds(hotShare / SPLIT_INTO),
        hot: false,
      }))
    : [{ name: 'Task 0', share: hotShare, seconds: seconds(hotShare), hot: skewed }]
  const normal = (name: string): SimTask => ({
    name,
    share: rest,
    seconds: seconds(rest),
    hot: false,
  })
  const tasks = [...hotTasks, normal('Task 1'), normal('Task 2'), normal(`Task ${PARTITIONS - 1}`)]
  const stage = Math.max(...tasks.map((t) => t.seconds))
  return { tasks, stage, split }
}
