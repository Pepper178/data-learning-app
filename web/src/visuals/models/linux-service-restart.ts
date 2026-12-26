// systemd restarting a service, and the small views around it. Facts (systemd):
// - Restart= table, clean exits (status 0, SIGHUP, SIGINT, SIGTERM, SIGPIPE), RestartSec
//   default 100ms: https://man7.org/linux/man-pages/man5/systemd.service.5.html
// - StartLimitIntervalSec 10s and StartLimitBurst 5 by default, reset-failed:
//   https://man7.org/linux/man-pages/man5/systemd.unit.5.html and systemd-system.conf(5)
// - The window starts at the first counted start and resets after the interval:
//   https://github.com/systemd/systemd/blob/main/src/basic/ratelimit.c
// - Requires= and After=: man5/systemd.unit.5.html
// - cron: crontab(5) and cron(8) of Ubuntu 24.04 (SHELL /bin/sh, PATH /usr/bin:/bin,
//   % is a newline); flock: https://man7.org/linux/man-pages/man1/flock.1.html
// A run that lasts 1 s and the times are example values.
import type { Machine } from '../kit/sim'
import { predictOnce } from './predict-once'

export type Policy = 'no' | 'on-failure' | 'always'
export type Ending = 'ok' | 'error' | 'term' | 'kill'
export interface Settings {
  policy: Policy
  ending: Ending
  /** RestartSec in seconds. */
  wait: number
}

export const BURST = 5
export const INTERVAL = 10
export const RUN_S = 1
const SHOWN = 8

export const ENDINGS: Record<Ending, { text: string; clean: boolean }> = {
  ok: { text: 'exits with status 0', clean: true },
  error: { text: 'exits with status 1', clean: false },
  term: { text: 'gets SIGTERM from kill', clean: true },
  kill: { text: 'gets SIGKILL', clean: false },
}

export const restarts = (p: Policy, e: Ending) =>
  p === 'always' || (p === 'on-failure' && !ENDINGS[e].clean)

export interface Unit {
  now: number
  active: 'inactive' | 'running' | 'waiting' | 'failed' | 'limit'
  windowStart: number
  inWindow: number
  starts: number
}

export type UnitEvent =
  { type: 'start' } | { type: 'end' } | { type: 'restart' } | { type: 'reset' }

const seconds = (t: number) => `${Math.round(t * 10) / 10} s`

function tryStart(u: Unit, now: number, how: string): { state: Unit; note: string } {
  const fresh = u.starts === 0 || now - u.windowStart > INTERVAL
  const windowStart = fresh ? now : u.windowStart
  const count = fresh ? 0 : u.inWindow
  if (count >= BURST)
    return {
      state: { ...u, now, active: 'limit' },
      note: `Start ${count + 1} within ${INTERVAL} s is refused. The unit is failed: start-limit-hit.`,
    }
  return {
    state: { now, active: 'running', windowStart, inWindow: count + 1, starts: u.starts + 1 },
    note: `${how} at ${seconds(now)}: start ${count + 1} of ${BURST} in this ${INTERVAL} s window.`,
  }
}

/** True when the policy and wait make the sixth start fall inside the window. */
export const hitsLimit = (s: Settings) =>
  restarts(s.policy, s.ending) && BURST * (RUN_S + s.wait) <= INTERVAL

export function service(s: Settings) {
  const base: Machine<Unit, UnitEvent> = {
    initial: { now: 0, active: 'inactive', windowStart: 0, inWindow: 0, starts: 0 },
    intro: 'etl.service is loaded and stopped. Start it.',
    step: (u, e) => {
      switch (e.type) {
        case 'start':
          return u.active === 'inactive' || u.active === 'failed' || u.active === 'limit'
            ? tryStart(u, u.now, 'systemctl start')
            : null
        case 'end': {
          if (u.active !== 'running') return null
          const again = restarts(s.policy, s.ending)
          const active = again ? 'waiting' : ENDINGS[s.ending].clean ? 'inactive' : 'failed'
          const how = `After ${RUN_S} s the loader ${ENDINGS[s.ending].text}.`
          const then = again
            ? ` Restart=${s.policy} restarts it after ${seconds(s.wait)}.`
            : ` Restart=${s.policy} leaves it ${active}.`
          return { state: { ...u, now: u.now + RUN_S, active }, note: how + then }
        }
        case 'restart':
          return u.active === 'waiting' ? tryStart(u, u.now + s.wait, 'systemd restarts it') : null
        case 'reset':
          return u.active === 'limit' || u.active === 'failed'
            ? {
                state: { ...u, active: 'inactive', inWindow: 0, starts: 0 },
                note: 'reset-failed clears the failed state and the start counter.',
              }
            : null
      }
    },
    next: (u) => {
      if (u.starts === 0 && u.active === 'inactive') return { type: 'start' }
      if (u.starts >= SHOWN) return null
      if (u.active === 'running') return { type: 'end' }
      return u.active === 'waiting' ? { type: 'restart' } : null
    },
  }
  const answer = hitsLimit(s)
    ? 'It gives up at the limit'
    : restarts(s.policy, s.ending)
      ? 'It goes on restarting'
      : 'No restart at all'
  return predictOnce(base, {
    place: 'service',
    ask: () => ({
      text: 'The loader ends this way after 1 s, every time. What will systemd do?',
      options: ['It goes on restarting', 'It gives up at the limit', 'No restart at all'],
      answer,
      why: hitsLimit(s)
        ? `Six starts fit into ${INTERVAL} s, and only ${BURST} are allowed.`
        : restarts(s.policy, s.ending)
          ? `With ${seconds(s.wait)} between runs, fewer than ${BURST + 1} starts fit into ${INTERVAL} s.`
          : `Restart=${s.policy} does not restart after this ending.`,
    }),
    decides: (e, u) =>
      (e.type === 'end' && !restarts(s.policy, s.ending)) ||
      (e.type === 'restart' && (u.inWindow >= BURST || u.starts >= SHOWN - 1)),
  })
}

export const unitFile = (s: Settings) => [
  '[Service]',
  'ExecStart=/opt/etl/load.sh',
  `Restart=${s.policy}`,
  `RestartSec=${s.wait < 1 ? '100ms' : s.wait}`,
]

// ---------- Small view: requirement and order ----------

export type Lines = 'none' | 'after' | 'both'
export const UNIT_LINES: Record<
  Lines,
  { label: string; code: string[]; pulled: boolean; ordered: boolean }
> = {
  none: { label: 'Neither', code: ['[Unit]'], pulled: false, ordered: false },
  after: {
    label: 'After=',
    code: ['[Unit]', 'After=postgresql.service'],
    pulled: false,
    ordered: true,
  },
  both: {
    label: 'Requires= and After=',
    code: ['[Unit]', 'Requires=postgresql.service', 'After=postgresql.service'],
    pulled: true,
    ordered: true,
  },
}

// ---------- Small view: your shell against cron ----------

export type Cmd = 'path' | 'source' | 'relative'
export const CRON: Record<Cmd, { line: string; shell: string; cron: string; why: string }> = {
  path: {
    line: 'pg_dump orders',
    shell: 'runs /usr/local/bin/pg_dump',
    cron: 'pg_dump: not found',
    why: "cron's PATH is /usr/bin:/bin. Write the full path or set PATH in the crontab.",
  },
  source: {
    line: 'source env.sh',
    shell: 'bash reads env.sh',
    cron: 'source: not found',
    why: 'source is a bash word. dash uses a dot: . ./env.sh',
  },
  relative: {
    line: './load.sh',
    shell: 'runs it from /opt/etl',
    cron: './load.sh: not found',
    why: 'cron starts in your home folder. Add cd /opt/etl first, or use the full path.',
  },
}

// ---------- Small view: a lock that survives a crash, or not ----------

export type Tool = 'touch' | 'flock'
export interface Job {
  running: boolean
  file: boolean
  ran: number
}
export function lockJob(tool: Tool): Machine<Job, 'run' | 'kill'> {
  return {
    initial: { running: false, file: false, ran: 0 },
    intro: 'The job is not running. Start it, then kill it, then start it again.',
    step: (j, e) => {
      if (e === 'kill')
        return j.running
          ? {
              state: { ...j, running: false },
              note:
                tool === 'flock'
                  ? 'SIGKILL: the process ends, and the kernel releases its lock.'
                  : 'SIGKILL: rm never ran. The lock file is still there.',
            }
          : null
      if (j.running)
        return { state: j, note: 'The lock is held, so this second run exits at once.' }
      if (tool === 'touch' && j.file)
        return { state: j, note: '"already running", says the script. Nothing is running.' }
      return {
        state: { running: true, file: true, ran: j.ran + 1 },
        note: 'The job takes the lock and runs.',
      }
    },
    next: (j) =>
      j.running ? 'kill' : j.ran === 0 || (tool === 'flock' && j.ran < 2) ? 'run' : null,
  }
}
export const LOCK_CODE: Record<Tool, string[]> = {
  touch: ['[ -e etl.lock ] && exit', 'touch etl.lock', './load.sh; rm etl.lock'],
  flock: ['flock -n etl.lock ./load.sh'],
}
