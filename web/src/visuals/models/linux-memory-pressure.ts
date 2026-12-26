// Memory filling up: page cache, swap, then the OOM killer. Facts:
// - Page cache, reclaim and the OOM killer:
//   https://www.kernel.org/doc/html/latest/admin-guide/mm/concepts.html
// - The score is based on memory and swap use; oom_score_adj -1000 disables killing:
//   https://www.kernel.org/doc/html/latest/filesystems/proc.html
// - available, buff/cache: https://man7.org/linux/man-pages/man1/free.1.html
// - Load counts runnable and uninterruptible tasks:
//   https://man7.org/linux/man-pages/man5/proc_loadavg.5.html
// - used = total - available since procps-ng 4: https://man7.org/linux/man-pages/man1/free.1.html
// Simplified: the real kernel may swap some pages while cache is left, keeps reserves, and
// adds page tables and oom_score_adj to the size (mm/oom_kill.c, oom_badness). After a kill the
// model moves swapped pages back at once. The learner sees the main points under the controls.
// All sizes are example values in GB.
import type { Machine } from '../kit/sim'
import { predictOnce } from './predict-once'

export const RAM = 16
export const SWAP = 4
export const STEP = 4
export const NAMES = ['postgres', 'api', 'loader'] as const
export type Name = (typeof NAMES)[number]

export interface Mem {
  /** Memory of each process, in RAM and swap together. */
  proc: Record<Name, number>
  cache: number
  swapped: number
  killed: Name | null
  read: boolean
}

export type MemEvent = { type: 'read' } | { type: 'grow' }

export const used = (m: Mem) => NAMES.reduce((n, p) => n + m.proc[p], 0) - m.swapped
export const free = (m: Mem) => RAM - used(m) - m.cache
export const available = (m: Mem) => free(m) + m.cache

export function victim(proc: Record<Name, number>, protect: boolean): Name {
  return NAMES.filter((n) => !(protect && n === 'postgres')).reduce((a, b) =>
    proc[b] > proc[a] ? b : a,
  )
}

export interface Settings {
  swap: boolean
  protect: boolean
}

/** The loader asks for STEP GB: free memory, then cache, then swap, then a kill. */
function grow(m: Mem, s: Settings): { state: Mem; note: string } {
  const proc = { ...m.proc, loader: m.proc.loader + STEP }
  let need = Math.max(0, STEP - free(m))
  const dropped = Math.min(need, m.cache)
  need -= dropped
  const swap = Math.min(need, s.swap ? SWAP - m.swapped : 0)
  need -= swap
  if (need === 0) {
    const state = { ...m, proc, cache: m.cache - dropped, swapped: m.swapped + swap }
    const note = swap
      ? `The loader gets ${STEP} GB. ${swap} GB of process memory is written to swap: the server slows down.`
      : dropped
        ? `The loader gets ${STEP} GB. The kernel gives back ${dropped} GB of page cache for it.`
        : `The loader gets ${STEP} GB from free memory.`
    return { state, note }
  }
  const dead = victim(proc, s.protect)
  // Only a victim's own memory is freed; swap it used is freed with it.
  const after = { ...proc, [dead]: 0 }
  const total = NAMES.reduce((n, p) => n + after[p], 0)
  const swapped = Math.max(0, Math.min(m.swapped + swap, total - (RAM - (m.cache - dropped))))
  return {
    state: { ...m, proc: after, cache: m.cache - dropped, swapped, killed: dead },
    note: `Nothing is left to reclaim. The OOM killer sends SIGKILL to ${dead}, the highest score.`,
  }
}

export function memory(s: Settings) {
  const base: Machine<Mem, MemEvent> = {
    initial: {
      proc: { postgres: 10, api: 1, loader: 1 },
      cache: 1,
      swapped: 0,
      killed: null,
      read: false,
    },
    intro: 'A 16 GB server with Postgres, an API and a loader. Step forward.',
    step: (m, e) => {
      if (e.type === 'read') {
        const got = Math.min(6, free(m))
        return got > 0
          ? {
              state: { ...m, cache: m.cache + got, read: true },
              note: `A big file is read. ${got} GB of it stays in the page cache.`,
            }
          : null
      }
      return m.proc.loader > 0 && !m.killed ? grow(m, s) : null
    },
    next: (m) => {
      if (m.killed) return null
      return !m.read && free(m) > 0 ? { type: 'read' } : { type: 'grow' }
    },
  }
  return predictOnce(base, {
    place: 'memory',
    ask: (m, after) => {
      const next = after({ type: 'grow' })
      if (!next || m.killed || free(m) >= STEP || m.cache === 0) return null
      return {
        text: `Only ${free(m)} GB is free and the loader asks for ${STEP} GB. What happens?`,
        options: ['Cache shrinks', 'A process is killed'],
        answer: next.killed ? 'A process is killed' : 'Cache shrinks',
        why: next.killed
          ? 'Cache and swap together were not enough.'
          : 'Page cache can be dropped and read again from disk.',
      }
    },
    decides: (e) => e.type === 'grow',
  })
}

// ---------- Small view: load average against cores ----------

export const CORES = 4
export function load(running: number, blocked: number) {
  return { load: running + blocked, cpu: Math.round((Math.min(running, CORES) / CORES) * 100) }
}

// ---------- Small view: free against available ----------

export function freeOutput(asked: boolean) {
  const total = 32
  const app = asked ? 14 : 6
  const cache = asked ? 17 : 24
  return { total, used: app, free: total - app - cache, cache, available: total - app }
}
