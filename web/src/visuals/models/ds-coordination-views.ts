// Small views for "Start-up order and coordination". Checked against
// https://docs.docker.com/reference/dockerfile/#healthcheck (starting, healthy, unhealthy after
// `retries` failures in a row), Argo CD's NextRetryAt in
// https://github.com/argoproj/argo-cd/blob/master/pkg/apis/application/v1alpha1/types.go,
// https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/ (full jitter) and
// https://github.com/kubernetes/client-go/blob/master/tools/leaderelection/leaderelection.go
// (a lease expires after LeaseDuration without a renewal; no fencing).
// All durations, counts and names are example values.
import type { Machine } from '../kit/sim'

// ---------- 1. A health check, probe by probe ----------

export const INTERVAL_S = 10
export const RETRIES = 6
export interface ProbeState {
  t: number
  /** When the FE can answer queries. */
  readyAt: number
  fails: number
  status: 'starting' | 'healthy' | 'unhealthy'
}
export interface ProbeEvent {
  type: 'probe' | 'slow'
}
export const PROBE: Machine<ProbeState, ProbeEvent> = {
  initial: { t: 0, readyAt: 25, fails: 0, status: 'starting' },
  intro: `The process of starrocks-fe is running. Docker asks every ${INTERVAL_S} seconds: do you answer a query?`,
  step(s, e) {
    if (e.type === 'slow')
      return s.t > 0
        ? null
        : {
            state: { ...s, readyAt: s.readyAt === 25 ? 75 : 25 },
            note:
              s.readyAt === 25
                ? 'Today the FE has a lot of metadata to load. It needs 75 seconds before it answers.'
                : 'A normal start again: the FE needs 25 seconds before it answers.',
          }
    if (s.t >= 90) return null
    const t = s.t + INTERVAL_S
    if (t >= s.readyAt)
      return {
        state: { ...s, t, fails: 0, status: 'healthy' },
        note:
          s.status === 'healthy'
            ? 'The probe succeeds again.'
            : s.status === 'unhealthy'
              ? 'The probe succeeds and the container is healthy. Too late: Compose had already given up on the services that wait for it.'
              : 'The probe succeeds: healthy. Services that wait for service_healthy start now.',
      }
    const fails = s.fails + 1
    return {
      state: { ...s, t, fails, status: fails >= RETRIES ? 'unhealthy' : 'starting' },
      note:
        fails === RETRIES
          ? `The ${RETRIES}th failure in a row: unhealthy. Compose stops waiting, and the services behind it do not start. This check needs more retries.`
          : fails > RETRIES
            ? 'The probe fails. The container stays unhealthy, though its process is still loading.'
            : 'The probe fails. The process runs, but it is not ready. The status stays starting.',
    }
  },
  next: () => ({ type: 'probe' }),
}

// ---------- 2. Argo CD's waits between tries ----------

const RETRY_LIMIT = 10
/** duration 30s, factor 2, maxDuration 5m, in minutes. */
const wait = (n: number) => Math.min(5, 0.5 * 2 ** n)
/** Minutes at which a sync is tried: the first one, then up to ten retries. */
export const TRIES: readonly number[] = Array.from({ length: RETRY_LIMIT }, (_, i) => i).reduce(
  (at, n) => [...at, (at.at(-1) ?? 0) + wait(n)],
  [0],
)
export const firstSuccess = (readyMin: number) => TRIES.findIndex((t) => t >= readyMin)
export const minutes = (m: number) =>
  m < 1 ? `${m * 60} s` : `${Math.floor(m)} min${m % 1 ? ' 30 s' : ''}`

// ---------- 3. A set-up job that can run twice ----------

export interface JobState {
  checks: boolean
  node: boolean
  /** Version of the root password in StarRocks and in .env. */
  inside: number
  env: number
  runs: number
  result: 'none' | 'exit 0' | 'exit 1'
}
export interface JobEvent {
  type: 'run' | 'password' | 'checks'
}
export const JOB: Machine<JobState, JobEvent> = {
  initial: { checks: false, node: false, inside: 1, env: 1, runs: 0, result: 'none' },
  intro:
    'The job adds the compute node, then sets the password from .env. Run it, change the password, and run it again. Then let it check first.',
  step(s, e) {
    if (e.type === 'password')
      return s.env >= 9
        ? null
        : {
            state: { ...s, env: s.env + 1 },
            note: `.env now has password ${s.env + 1}, and StarRocks still uses password ${s.inside}. The next run of the job should change that.`,
          }
    if (e.type === 'checks')
      return {
        state: { ...s, checks: !s.checks },
        note: s.checks
          ? 'The job adds the compute node without looking.'
          : 'The job now looks at SHOW COMPUTE NODES first and adds the node only if it is missing.',
      }
    if (s.runs >= 9) return null
    if (s.node && !s.checks)
      return {
        state: { ...s, runs: s.runs + 1, result: 'exit 1' },
        note: `ALTER SYSTEM ADD COMPUTE NODE fails: the node is already there. The job stops, and never gets to the password.${s.env === s.inside ? '' : ` StarRocks stays on password ${s.inside}.`}`,
      }
    return {
      state: { ...s, node: true, inside: s.env, runs: s.runs + 1, result: 'exit 0' },
      note: `${s.node ? 'The node is there, so the job skips it' : 'The job adds the node'} and sets password ${s.env}. ${s.node && s.inside === s.env ? 'Nothing changed, and that is fine.' : 'StarRocks now matches .env.'}`,
    }
  },
  next: () => ({ type: 'run' }),
}

// ---------- 4. Forty clients and a server that comes back ----------

export type Policy = 'fixed' | 'backoff' | 'jitter'
export const CLIENTS = 40
/** Calls the server can take per second; it refuses the rest. */
export const CAPACITY = 8
const BACK_AT = 6
const BASE = 1
const CAP = 16
const FIXED = 4
export const BUCKET_S = 8
export const BUCKETS = 8

/** A small fixed sequence of numbers in [0, 1), so that every run looks the same. */
function random(seed: number) {
  let x = seed
  return () => {
    x = (x * 1_103_515_245 + 12_345) % 2_147_483_648
    return x / 2_147_483_648
  }
}

export function herd(policy: Policy) {
  const next = random(7)
  const delay = (attempt: number) => {
    if (policy === 'fixed') return FIXED
    const full = Math.min(CAP, BASE * 2 ** attempt)
    return policy === 'backoff' ? full : next() * full
  }
  // Every client lost its connection at second 0 and plans its first retry.
  let open = Array.from({ length: CLIENTS }, () => ({ at: delay(0), attempt: 0 }))
  const perSecond: number[] = []
  let lastServed = 0
  let calls = 0
  for (let second = 0; open.length > 0 && second < 200; second++) {
    const now = open.filter((c) => c.at < second + 1).sort((a, b) => a.at - b.at)
    perSecond.push(now.length)
    calls += now.length
    const served = new Set(second >= BACK_AT ? now.slice(0, CAPACITY) : [])
    if (served.size > 0) lastServed = second
    open = open
      .filter((c) => !served.has(c))
      .map((c) =>
        now.includes(c) ? { at: c.at + delay(c.attempt + 1), attempt: c.attempt + 1 } : c,
      )
  }
  const busiest = Array.from({ length: BUCKETS }, (_, b) =>
    Math.max(0, ...perSecond.slice(b * BUCKET_S, (b + 1) * BUCKET_S)),
  )
  return { busiest, calls, lastServed, peak: Math.max(0, ...perSecond.slice(BACK_AT)) }
}

// ---------- 5. A lease: leadership that runs out ----------

export const LEASE_S = 15
export interface LeaseState {
  t: number
  holder: 'A' | 'B'
  renewed: number
  /** Goes up with every change of leader. */
  term: number
  paused: boolean
  /** A still acts as the leader, whatever the lease says. */
  believes: boolean
}
export interface LeaseEvent {
  type: 'time' | 'pause'
}
export const LEASE: Machine<LeaseState, LeaseEvent> = {
  initial: { t: 0, holder: 'A', renewed: 0, term: 1, paused: false, believes: true },
  intro: `Two copies of a controller run, and only the holder of the lease may act. A holds it and renews it. A lease that is not renewed for ${LEASE_S} seconds is free. Freeze A and let time pass.`,
  step(s, e) {
    if (e.type === 'pause') {
      if (!s.paused)
        return {
          state: { ...s, paused: true },
          note: s.believes
            ? 'A freezes, for example because its node has no CPU left. It cannot renew, and it cannot know that it is late.'
            : 'A freezes. It is only waiting in line, so nothing changes.',
        }
      return {
        state: { ...s, paused: false },
        note:
          s.believes && s.holder === 'B'
            ? 'A wakes up in the middle of its work and still thinks it is the leader. Until it reads the lease, two copies act. The stores they write to should refuse the old term.'
            : s.holder === 'B'
              ? 'A runs again. B holds the lease, and A knows it, so A goes on waiting.'
              : 'A runs again and still holds the lease. It renews it at its next try.',
      }
    }
    if (s.t >= 95) return null
    const t = s.t + 5
    if (s.holder === 'B')
      return {
        state: { ...s, t, renewed: t, believes: s.paused ? s.believes : false },
        note:
          !s.paused && s.believes
            ? 'A reads the lease, sees B as the holder and stops acting. It is now the one that waits.'
            : 'B renews its lease and goes on working.',
      }
    if (!s.paused)
      return {
        state: { ...s, t, renewed: t },
        note: 'A renews the lease. B sees that and keeps waiting.',
      }
    if (t - s.renewed < LEASE_S)
      return {
        state: { ...s, t },
        note: `No renewal for ${t - s.renewed} seconds. B may not take over yet: A could just be slow. Nobody does the work.`,
      }
    return {
      state: { ...s, t, holder: 'B', renewed: t, term: s.term + 1 },
      note: `No renewal for ${t - s.renewed} seconds: the lease has run out. B takes it, as term ${s.term + 1}, and starts working.`,
    }
  },
  next: () => ({ type: 'time' }),
}
