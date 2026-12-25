// Small views for "Jobs and CronJobs for batch work". Checked against Kubernetes 1.38:
// https://kubernetes.io/docs/concepts/workloads/controllers/job/ (backoffLimit, delays of 10 s,
// 20 s, 40 s … up to 10 minutes, indexes 0 to completions - 1) and in the source
// pkg/controller/job/job_controller.go (failed when more pods failed than backoffLimit),
// .../docs/concepts/workloads/controllers/cron-jobs/ (startingDeadlineSeconds, time zones,
// history limits 3 and 1; cronjob_controllerv2.go deletes the oldest).
// Names, durations and counts are example values.
import type { Machine } from '../kit/sim'

// ---------- 1. Every failure is a new pod ----------

export const LIMIT = 3
export interface RetryState {
  failed: number
  result: 'running' | 'Complete' | 'Failed'
}
export interface RetryEvent {
  type: 'fail' | 'succeed'
}
/** Seconds the Job controller waits before the pod that follows failure n. */
export const delay = (n: number) => Math.min(600, 10 * 2 ** (n - 1))

export const RETRY: Machine<RetryState, RetryEvent> = {
  initial: { failed: 0, result: 'running' },
  intro: `Job load-rates calls an API that is sometimes down. restartPolicy is Never and backoffLimit is ${LIMIT}. You decide how each try ends.`,
  step(s, e) {
    if (s.result !== 'running') return null
    if (e.type === 'succeed')
      return {
        state: { ...s, result: 'Complete' },
        note: `The pod ends with exit code 0, and one success is all this Job needs: Complete.${s.failed > 0 ? ' The failed pods stay for a while, so you can read their logs.' : ''}`,
      }
    const failed = s.failed + 1
    return failed > LIMIT
      ? {
          state: { failed, result: 'Failed' },
          note: `Failure ${failed} is more than backoffLimit ${LIMIT} allows. The Job is Failed with reason BackoffLimitExceeded, and no new pod is created.`,
        }
      : {
          state: { ...s, failed },
          note: `The pod failed. The Job controller waits ${delay(failed)} s and creates a new pod: retry ${failed} of ${LIMIT}. The failed pod keeps its log.`,
        }
  },
  next: () => ({ type: 'fail' }),
}

// ---------- 2. An index belongs to a slice, not to a pod ----------

export const COMPLETIONS = 6
export const PARALLEL = 2
/** The default backoffLimit; the Job of this view does not set another one. */
const CRASHES = 6
export interface IndexState {
  /** Per index: how many pods it has had, and whether one succeeded. */
  slices: readonly { tries: number; done: boolean }[]
}
export interface IndexEvent {
  type: 'finish' | 'crash'
}
export const runningIndexes = (s: IndexState) =>
  s.slices.flatMap((x, i) => (x.tries > 0 && !x.done ? [i] : []))

const fill = (slices: IndexState['slices']): IndexState => {
  let free = PARALLEL - slices.filter((x) => x.tries > 0 && !x.done).length
  return { slices: slices.map((x) => (x.tries === 0 && free-- > 0 ? { ...x, tries: 1 } : x)) }
}
export const INDEXED: Machine<IndexState, IndexEvent> = {
  initial: fill(Array.from({ length: COMPLETIONS }, () => ({ tries: 0, done: false }))),
  intro: `An Indexed Job loads ${COMPLETIONS} regions, ${PARALLEL} at a time. The app picks its region with JOB_COMPLETION_INDEX. Let a pod finish or crash and watch which index comes next.`,
  step(s, e) {
    const i = runningIndexes(s)[0]
    if (i === undefined) return null
    if (e.type === 'crash') {
      const crashes = s.slices.reduce((sum, x) => sum + Math.max(0, x.tries - 1), 0) + 1
      if (crashes > CRASHES) return null
      return {
        state: {
          slices: s.slices.map((x, n) => (n === i ? { ...x, tries: x.tries + 1 } : x)),
        },
        note: `The pod of index ${i} crashed. After a short wait a new pod gets the same index ${i}, and starts region ${i} from the beginning. It must replace what the first pod wrote.${crashes === CRASHES ? ` That was crash ${CRASHES}, the default backoffLimit: one more would fail the whole Job.` : ''}`,
      }
    }
    const state = fill(s.slices.map((x, n) => (n === i ? { ...x, done: true } : x)))
    const left = state.slices.filter((x) => !x.done).length
    return {
      state,
      note:
        left === 0
          ? `Index ${i} is done, and so are all ${COMPLETIONS}: the Job is Complete.`
          : `Index ${i} is done. ${left} left, and never more than ${PARALLEL} at once.`,
    }
  },
  next: () => ({ type: 'finish' }),
}

// ---------- 3. How late may a run start ----------

export const LATE_MIN = 30
const DUE = 2 * 60
const UTC_OFFSET = 7 * 60
const hhmm = (min: number) => {
  const m = (min + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}
export function lateStart(late: number) {
  return {
    local: hhmm(DUE + late),
    utc: hhmm(DUE + late - UTC_OFFSET),
    // The controller skips a run only when the deadline is before now.
    starts: late <= LATE_MIN,
  }
}

// ---------- 4. What the history limits keep ----------

export const KEEP = { ok: 3, failed: 1 } as const
export interface HistoryState {
  jobs: readonly { day: number; ok: boolean }[]
  day: number
}
export interface HistoryEvent {
  type: 'ok' | 'failed'
}
const job = (day: number) => ({ day, ok: true })
export const HISTORY: Machine<HistoryState, HistoryEvent> = {
  initial: { jobs: [job(1), job(2), job(3)], day: 3 },
  intro:
    'A nightly CronJob has run three times. Let more nights pass and watch which finished Jobs, with their pods and logs, are still there.',
  step(s, e) {
    const day = s.day + 1
    if (day > 12) return null
    const ok = e.type === 'ok'
    const jobs = [...s.jobs, { day, ok }]
    const same = jobs.filter((j) => j.ok === ok)
    const gone = same.length > KEEP[e.type] ? same[0] : undefined
    return {
      state: { day, jobs: jobs.filter((j) => j !== gone) },
      note:
        `Night ${day} ${ok ? 'succeeded' : 'failed'}. ` +
        (gone
          ? `That is one too many of its kind, so the Job of night ${gone.day} is deleted, and its pod and log with it.`
          : 'It is within the limit, so nothing is deleted.'),
    }
  },
  next: () => ({ type: 'ok' }),
}
