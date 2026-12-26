// The kernel's permission check along a path, and the small views around it. Facts:
// - Each directory of a path needs search (x) permission; one class of bits is used:
//   https://man7.org/linux/man-pages/man7/path_resolution.7.html
// - Sticky and setgid bits on directories: https://man7.org/linux/man-pages/man7/inode.7.html
// - umask: https://man7.org/linux/man-pages/man2/umask.2.html
// Users, groups, paths and modes are example values. ACLs and security modules are left out.
import type { Machine } from '../kit/sim'
import { predictOnce } from './predict-once'

export type User = 'loader' | 'ana' | 'guest' | 'root'
export type Op = 'read' | 'create' | 'delete'
export type DirMode = '2770' | '750' | '740' | '700'
export type FileMode = '640' | '600' | '044'
export interface Settings {
  user: User
  op: Op
  dir: DirMode
  file: FileMode
}

export const GROUPS: Record<User, readonly string[]> = {
  loader: ['etl'],
  ana: ['etl'],
  guest: [],
  root: [],
}

interface Item {
  path: string
  mode: string
  owner: string
  group: string
}

export function items(s: Settings): Item[] {
  return [
    { path: '/', mode: '755', owner: 'root', group: 'root' },
    { path: '/srv', mode: '755', owner: 'root', group: 'root' },
    { path: '/srv/etl', mode: '750', owner: 'root', group: 'etl' },
    { path: '/srv/etl/in', mode: s.dir, owner: 'ana', group: 'etl' },
    { path: '/srv/etl/in/orders.csv', mode: s.file, owner: 'ana', group: 'etl' },
  ]
}

export type Class = 'owner' | 'group' | 'others'
export const classOf = (user: User, item: { owner: string; group: string }): Class =>
  item.owner === user ? 'owner' : GROUPS[user].includes(item.group) ? 'group' : 'others'

export function bits(mode: string, cls: Class): string {
  const digit = Number(mode.slice(-3)[{ owner: 0, group: 1, others: 2 }[cls]])
  return `${digit & 4 ? 'r' : '-'}${digit & 2 ? 'w' : '-'}${digit & 1 ? 'x' : '-'}`
}

export interface Check {
  path: string
  cls: Class | 'root'
  has: string
  need: string
  ok: boolean
}

/** The checks in order; the list ends at the first one that fails. */
export function checks(s: Settings): Check[] {
  const all = items(s)
  const dirs = all.slice(0, 4)
  const file = all[4] as Item
  const needs: [Item, string][] = dirs.map((d, i) => [d, i === 3 && s.op !== 'read' ? 'wx' : 'x'])
  if (s.op === 'read') needs.push([file, 'r'])
  const out: Check[] = []
  for (const [item, need] of needs) {
    const cls = s.user === 'root' ? 'root' : classOf(s.user, item)
    const has = cls === 'root' ? 'all' : bits(item.mode, cls)
    const ok = cls === 'root' || [...need].every((n) => has.includes(n))
    out.push({ path: item.path, cls, has, need, ok })
    if (!ok) break
  }
  return out
}

export const allowed = (s: Settings) => checks(s).every((c) => c.ok)

export const command = (s: Settings) =>
  s.op === 'read'
    ? 'cat /srv/etl/in/orders.csv'
    : s.op === 'create'
      ? 'touch /srv/etl/in/new.csv'
      : 'rm /srv/etl/in/orders.csv'

export interface Walk {
  done: number
}
export type WalkEvent = { type: 'check' }

export function permissionWalk(s: Settings) {
  const list = checks(s)
  const machine: Machine<Walk, WalkEvent> = {
    initial: { done: 0 },
    intro: `The kernel is about to check ${s.user}. Step along the path.`,
    step: ({ done }) => {
      const c = list[done]
      if (!c) return null
      const who =
        c.cls === 'root'
          ? 'root bypasses the read, write and search bits'
          : `${s.user} is in the ${c.cls} class: ${c.has}, needs ${c.need}`
      const end = !c.ok
        ? ' Permission denied. Nothing after this is checked.'
        : done === list.length - 1
          ? ' Allowed: the command runs.'
          : ' Passed.'
      return { state: { done: done + 1 }, note: `${c.path}: ${who}.${end}` }
    },
    next: ({ done }) => (done < list.length ? { type: 'check' } : null),
  }
  return predictOnce(machine, {
    place: 'filesystem',
    ask: ({ done }) =>
      done < list.length
        ? {
            text: `Will "${command(s)}" work for ${s.user}?`,
            options: ['It works', 'Permission denied'],
            answer: allowed(s) ? 'It works' : 'Permission denied',
            why: allowed(s)
              ? 'Every check on the path passed.'
              : `The check of ${list.at(-1)?.path} failed.`,
          }
        : null,
    decides: (_, { done }) => done === list.length - 1,
  })
}

// ---------- Small view: what each directory bit allows ----------

export const DIR_BITS = ['r--', '--x', 'r-x', 'rw-', '-wx'] as const
export type DirBits = (typeof DIR_BITS)[number]

export function dirAllows(b: DirBits) {
  const r = b.includes('r')
  const w = b.includes('w')
  const x = b.includes('x')
  return [
    { cmd: 'ls in/', ok: r, what: r ? (x ? 'lists files' : 'names only') : 'denied' },
    { cmd: 'cat in/a.csv', ok: x, what: x ? 'reads it' : 'denied' },
    { cmd: 'touch in/new', ok: w && x, what: w && x ? 'creates it' : 'denied' },
    { cmd: 'rm in/a.csv', ok: w && x, what: w && x ? 'removes it' : 'denied' },
  ]
}

// ---------- Small view: umask ----------

export const UMASKS = ['022', '002', '027', '007'] as const
export const masked = (asked: number, umask: string) =>
  (asked & ~parseInt(umask, 8)).toString(8).padStart(3, '0')
export const symbolic = (mode: string) =>
  [...mode]
    .map((d) => {
      const n = Number(d)
      return `${n & 4 ? 'r' : '-'}${n & 2 ? 'w' : '-'}${n & 1 ? 'x' : '-'}`
    })
    .join('')

// ---------- Small view: a shared folder ----------

export const dropFiles = (setgid: boolean) =>
  ['ana', 'ben'].map((user) => ({ user, group: setgid ? 'etl' : user }))
