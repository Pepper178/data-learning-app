// Names, links and open files. Facts:
// - A directory maps names to inodes; hard links and the link count:
//   https://man7.org/linux/man-pages/man7/inode.7.html and man2/link.2.html (EXDEV, EPERM)
// - Space is freed when the last name is gone and no process has the file open:
//   https://man7.org/linux/man-pages/man2/unlink.2.html
// - Symbolic links: https://man7.org/linux/man-pages/man7/symlink.7.html
// - Bytes per inode 16384 and block size 4096 are the ext4 defaults in /etc/mke2fs.conf of
//   Ubuntu 24.04; https://man7.org/linux/man-pages/man8/mke2fs.8.html
// Inode numbers, sizes and the process id are example values.
import type { Machine } from '../kit/sim'
import { predictOnce } from './predict-once'

export const SIZE_GB = 30
export const INODE = 531
export const PID = 4211

export interface Files {
  /** in/etl.log, archive/etl.log (hard link), latest (symbolic link) */
  main: boolean
  archive: boolean
  latest: boolean
  /** The loader holds the file open. */
  open: boolean
  linked: boolean
  softed: boolean
  opened: boolean
  truncated: boolean
}

export type LinkEvent =
  | { type: 'hard' }
  | { type: 'soft' }
  | { type: 'open' }
  | { type: 'rmMain' }
  | { type: 'rmArchive' }
  | { type: 'close' }
  | { type: 'truncate' }

export const names = (f: Files) => Number(f.main) + Number(f.archive)
export const exists = (f: Files) => names(f) > 0 || f.open
/** What `df` counts: the blocks in use. */
export const dfGb = (f: Files) => (exists(f) && !f.truncated ? SIZE_GB : 0)
/** What `du` counts: files it can reach by name, each inode once. */
export const duGb = (f: Files) => (names(f) > 0 && !f.truncated ? SIZE_GB : 0)
/** The symbolic link works while the path it stores exists. */
export const dangling = (f: Files) => f.latest && !f.main

const start: Files = {
  main: true,
  archive: false,
  latest: false,
  open: false,
  linked: false,
  softed: false,
  opened: false,
  truncated: false,
}

const after = (f: Files, patch: Partial<Files>, note: string) => ({
  state: { ...f, ...patch },
  note,
})

const freedNote = (f: Files) =>
  names(f) > 0
    ? 'Another name is left, so the file stays.'
    : f.open && f.truncated
      ? `No name is left, but PID ${PID} has the file open. It holds 0 bytes, so df stays at 0.`
      : f.open
        ? `No name is left, but PID ${PID} has the file open. The blocks stay in use.`
        : 'No name is left and nothing holds it open. The blocks are free.'

const base: Machine<Files, LinkEvent> = {
  initial: start,
  intro: `in/etl.log is one name for inode ${INODE}. Step forward, or choose what to do.`,
  step: (f, e) => {
    switch (e.type) {
      case 'hard':
        return f.main && !f.archive
          ? after(
              f,
              { archive: true, linked: true },
              'ln adds a second name for the same inode. Nothing is copied.',
            )
          : null
      case 'soft':
        return f.main && !f.latest
          ? after(
              f,
              { latest: true, softed: true },
              'ln -s makes a new small file that holds the path in/etl.log.',
            )
          : null
      case 'open':
        return !f.open && names(f) > 0
          ? after(
              f,
              { open: true, opened: true },
              `The loader (PID ${PID}) opens the file. It now holds the inode, not the name.`,
            )
          : null
      case 'rmMain': {
        if (!f.main) return null
        const next = { ...f, main: false }
        return after(next, {}, `rm in/etl.log removes that name. ${freedNote(next)}`)
      }
      case 'rmArchive': {
        if (!f.archive) return null
        const next = { ...f, archive: false }
        return after(next, {}, `rm archive/etl.log removes that name. ${freedNote(next)}`)
      }
      case 'close':
        if (!f.open) return null
        return after(
          f,
          { open: false },
          names(f) > 0
            ? 'The loader closes the file. It still has a name, so the file stays.'
            : f.truncated
              ? 'The loader closes the file. It had no name left, so its inode is free too.'
              : 'The loader closes the file. It had no name left, so the blocks are free now.',
        )
      case 'truncate':
        return f.open && !f.truncated
          ? after(
              f,
              { truncated: true },
              `": > /proc/${PID}/fd/3" cuts the file to 0 bytes. The loader keeps running.`,
            )
          : null
    }
  },
  next: (f) => {
    if (!f.linked && f.main) return { type: 'hard' }
    if (!f.softed && f.main) return { type: 'soft' }
    if (!f.opened && names(f) > 0) return { type: 'open' }
    if (f.main) return { type: 'rmMain' }
    if (f.archive) return { type: 'rmArchive' }
    if (f.open) return { type: 'close' }
    return null
  },
}

const removes = (e: LinkEvent) => e.type === 'rmMain' || e.type === 'rmArchive'

export const inodeLinks = predictOnce(base, {
  place: 'filesystem',
  ask: (f) =>
    f.open && !f.truncated && names(f) === 1
      ? {
          text: `The loader holds the file and one name is left. You remove that name. How much space does df get back?`,
          options: [`${SIZE_GB} GB`, 'Nothing yet'],
          answer: 'Nothing yet',
          why: 'An open file keeps its blocks until the last process closes it.',
        }
      : null,
  decides: (e) => removes(e),
})

// ---------- Small view: walk a path, one directory at a time ----------

export type PathChoice = 'file' | 'hard' | 'soft'
export const PATHS: Record<PathChoice, { path: string; steps: readonly [string, string][] }> = {
  file: {
    path: '/srv/in/a.csv',
    steps: [
      ['/', 'srv → inode 12'],
      ['srv/', 'in → inode 40'],
      ['in/', 'a.csv → inode 531'],
    ],
  },
  hard: {
    path: '/srv/old/a.csv',
    steps: [
      ['/', 'srv → inode 12'],
      ['srv/', 'old → inode 77'],
      ['old/', 'a.csv → inode 531'],
    ],
  },
  soft: {
    path: '/srv/latest',
    steps: [
      ['/', 'srv → inode 12'],
      ['srv/', 'latest → inode 90'],
      ['inode 90', 'symbolic link: "in/a.csv"'],
      ['srv/', 'in → inode 40'],
      ['in/', 'a.csv → inode 531'],
    ],
  },
}

// ---------- Small view: the link count ----------

export interface Names {
  in: boolean
  old: boolean
}
export const linkCount: Machine<Names, keyof Names> = {
  initial: { in: true, old: true },
  intro: 'Two names, one inode: the link count is 2. Remove the names.',
  step: (s, name) => {
    if (!s[name]) return null
    const next = { ...s, [name]: false }
    const left = Number(next.in) + Number(next.old)
    return {
      state: next,
      note: left
        ? `${name}/a.csv is gone. Link count 1: the data stays and reads as before.`
        : `${name}/a.csv is gone. Link count 0 and nothing has it open: the blocks are free.`,
    }
  },
  next: (s) => (s.in ? 'in' : s.old ? 'old' : null),
}

// ---------- Small view: which runs out first, blocks or inodes? ----------

export const FS_GB = 100
export const BLOCK = 4096
export const PER_INODE = 16384
export const FILE_SIZES = [1, 4, 16, 1024] as const

/** A 100 GB ext4 filled with files of one size, until blocks or inodes run out. */
export function fill(kb: number) {
  const bytes = FS_GB * 1024 ** 3
  const inodes = bytes / PER_INODE
  const perFile = Math.ceil((kb * 1024) / BLOCK) * BLOCK
  const byBlocks = Math.floor(bytes / perFile)
  const files = Math.min(inodes, byBlocks)
  return {
    files,
    inodes,
    inodePct: Math.round((files / inodes) * 100),
    blockPct: Math.round(((files * perFile) / bytes) * 100),
  }
}
