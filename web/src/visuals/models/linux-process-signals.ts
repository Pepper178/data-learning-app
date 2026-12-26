// A wrapper script and its loader under signals. Facts:
// - SIGTERM and SIGKILL defaults; SIGKILL cannot be caught or ignored:
//   https://man7.org/linux/man-pages/man7/signal.7.html
// - States R, S, D, T, Z: https://man7.org/linux/man-pages/man1/ps.1.html
// - Zombies, and adoption by init or a subreaper: https://man7.org/linux/man-pages/man2/wait.2.html
// - fork and exec: man2/fork.2.html, man2/execve.2.html
// Some kernel waits are killable, such as many NFS waits (TASK_KILLABLE in fs/nfs/inode.c and
// net/sunrpc/sched.c of Linux 6.8); the model shows the plain uninterruptible case.
// PIDs and file names are example values.
import type { Machine } from '../kit/sim'
import { predictOnce } from './predict-once'

export interface Proc {
  loader: 'R' | 'D' | 'Z' | 'gone'
  parent: boolean
  lock: boolean
  pending: 'TERM' | 'KILL' | null
  /** How the loader ended, as the parent reads it. */
  status: number | null
  stalled: boolean
}

export type ProcEvent =
  | { type: 'stall' }
  | { type: 'answer' }
  | { type: 'term' }
  | { type: 'kill' }
  | { type: 'wait' }
  | { type: 'endParent' }

const running = (p: Proc) => p.loader === 'R' || p.loader === 'D'

/** The loader ends. With a parent it stays a zombie; without, PID 1 collects it at once. */
function end(p: Proc, signal: 'TERM' | 'KILL', handles: boolean): { state: Proc; note: string } {
  const clean = signal === 'TERM' && handles
  const status = signal === 'KILL' ? 137 : 143
  const state: Proc = {
    ...p,
    loader: p.parent ? 'Z' : 'gone',
    pending: null,
    status,
    lock: clean ? false : p.lock,
  }
  const how = clean
    ? 'The loader catches TERM, removes the lock and exits 143.'
    : signal === 'TERM'
      ? 'The loader has no handler: TERM ends it at once. The lock file stays.'
      : 'KILL ends the loader. No code of it runs, so the lock file stays.'
  return {
    state,
    note: `${how} ${p.parent ? 'It is a zombie until run.sh waits.' : 'PID 1 collects it.'}`,
  }
}

export function signals(handles: boolean) {
  const base: Machine<Proc, ProcEvent> = {
    initial: { loader: 'R', parent: true, lock: true, pending: null, status: null, stalled: false },
    intro: 'run.sh started load.py, which made a lock file. Step forward, or send a signal.',
    step: (p, e) => {
      switch (e.type) {
        case 'stall':
          return p.loader === 'R'
            ? {
                state: { ...p, loader: 'D', stalled: true },
                note: 'The disk stops answering. The loader waits in state D.',
              }
            : null
        case 'answer':
          if (p.loader !== 'D') return null
          return p.pending
            ? end({ ...p, loader: 'R' }, p.pending, handles)
            : { state: { ...p, loader: 'R' }, note: 'The disk answers. The loader runs again.' }
        case 'term':
        case 'kill': {
          const sig = e.type === 'term' ? 'TERM' : 'KILL'
          if (!running(p)) return null
          if (p.loader === 'D') {
            if (p.pending === 'KILL' || p.pending === sig) return null
            return {
              state: { ...p, pending: sig },
              note: `${sig} is pending. In state D the loader cannot act on it yet.`,
            }
          }
          return end(p, sig, handles)
        }
        case 'wait':
          return p.loader === 'Z' && p.parent
            ? {
                state: { ...p, loader: 'gone' },
                note: `run.sh calls wait and reads status ${p.status}. The zombie is gone.`,
              }
            : null
        case 'endParent':
          if (!p.parent) return null
          return {
            state: { ...p, parent: false, loader: p.loader === 'Z' ? 'gone' : p.loader },
            note:
              p.loader === 'Z'
                ? 'run.sh ends. PID 1 adopts the zombie and collects it.'
                : p.loader === 'gone'
                  ? 'run.sh ends. It had no children left.'
                  : 'run.sh ends. The loader keeps running, adopted by PID 1.',
          }
      }
    },
    next: (p) => {
      if (p.loader === 'R') return p.stalled ? { type: 'term' } : { type: 'stall' }
      if (p.loader === 'D') return p.pending ? { type: 'answer' } : { type: 'term' }
      if (p.loader === 'Z' && p.parent) return { type: 'wait' }
      return null
    },
  }
  return predictOnce(base, {
    place: 'process table',
    ask: (p) =>
      p.loader === 'D' && !p.pending
        ? {
            text: 'The loader is in state D and you send a signal. What happens at once?',
            options: ['It ends', 'Nothing yet'],
            answer: 'Nothing yet',
            why: 'The signal waits until the uninterruptible wait is over.',
          }
        : null,
    decides: (e, p) => (e.type === 'term' || e.type === 'kill') && p.loader === 'D',
  })
}

// ---------- Small view: fork, exec, exit, wait ----------

export interface Life {
  step: number
}
export const LIFE: readonly { button: string; note: string; child: string | null }[] = [
  { button: '', note: 'You typed ls in the shell (PID 900).', child: null },
  {
    button: 'fork',
    note: 'fork: a copy of the shell, with a new PID.',
    child: 'PID 905 bash (copy)',
  },
  { button: 'exec ls', note: 'exec: same PID 905, now running ls.', child: 'PID 905 ls' },
  {
    button: 'ls exits',
    note: 'ls is done. Its status is kept for the parent.',
    child: 'PID 905 ls, Z, status 0',
  },
  { button: 'wait', note: 'The shell reads the status and 905 is gone.', child: null },
]
export const lifecycle: Machine<Life, number> = {
  initial: { step: 0 },
  intro: LIFE[0]?.note ?? '',
  step: ({ step }, to) => {
    const at = LIFE[to]
    return at && to === step + 1 ? { state: { step: to }, note: at.note } : null
  },
  next: ({ step }) => (step + 1 < LIFE.length ? step + 1 : null),
}

// ---------- Small view: what moves a process out of each state ----------

export const STATES = {
  R: { name: 'running or ready', waits: 'a free CPU', line: 'R    python3 transform.py' },
  S: { name: 'sleeping', waits: 'an event: data, a timer', line: 'S    bash run.sh' },
  D: { name: 'uninterruptible sleep', waits: 'disk or network I/O', line: 'D    cp big /mnt/nfs/' },
  T: { name: 'stopped', waits: 'SIGCONT (fg or bg)', line: 'T    less run.log' },
  Z: { name: 'zombie', waits: "the parent's wait()", line: 'Z    [load.py] <defunct>' },
} as const
export type StateLetter = keyof typeof STATES
