// Small views for "Storage and data that survives". Facts:
// - copy_up copies whole files; a deleted file is hidden by a whiteout file:
//   https://docs.docker.com/engine/storage/drivers/overlayfs-driver/
// - Forms of a volumes entry: https://docs.docker.com/reference/compose-file/services/#volumes
// - An empty volume is filled from the image, a non-empty one is not (copyExistingContents):
//   https://github.com/moby/moby/blob/master/daemon/container/container_unix.go
// - docker volume prune removes unused anonymous volumes only:
//   https://docs.docker.com/reference/cli/docker/volume/prune/
// - tmpfs counts toward the memory limit: https://docs.docker.com/engine/storage/tmpfs/
// Sizes, names and numbers are example values.
import type { Machine } from '../kit/sim'

// ---------- 1. Copy-on-write ----------

export const FILE_MB = 800
export interface CopyState {
  copy: 'none' | 'copied' | 'deleted'
  /** Whether the last event read from a layer, to show the arrow of the read. */
  read: boolean
  changes: number
}
export type CopyEvent = { type: 'read' } | { type: 'change' } | { type: 'delete' }

export const COPY_UP: Machine<CopyState, CopyEvent> = {
  initial: { copy: 'none', read: false, changes: 0 },
  intro: `stock.db came with the image and has ${FILE_MB} MB. What happens in the writable layer when the app uses it?`,
  step(s, e) {
    if (s.copy === 'deleted') return null
    switch (e.type) {
      case 'read':
        return {
          state: { ...s, read: true },
          note:
            s.copy === 'none'
              ? 'The app reads straight from the layer of the image. Nothing is copied, and every container of this image shares the file.'
              : 'The app reads the copy in the writable layer. It hides the file of the image.',
        }
      case 'change':
        return {
          state: { copy: 'copied', read: false, changes: s.changes + 1 },
          note:
            s.copy === 'none'
              ? `One changed row, but the whole file is copied up first: ${FILE_MB} MB. That is why the first write is slow.`
              : 'The copy is already there, so this write is quick. The file of the image is still as it was.',
        }
      case 'delete':
        return {
          state: { ...s, copy: 'deleted', read: false },
          note: 'The app sees no file any more. The layer of the image cannot change, so a small mark in the writable layer hides it. The image still has its 800 MB.',
        }
    }
  },
  next: () => null,
}

// ---------- 2. What the left side of a volumes entry means ----------

export type Source = 'name' | 'path' | 'none'
const TARGET = '/var/lib/postgresql/data'
export const SOURCES: Record<
  Source,
  { yaml: string; kind: string; host: string; start: string; note: string }
> = {
  name: {
    yaml: `- pgdata:${TARGET}`,
    kind: 'named volume',
    host: '/var/lib/docker/volumes/learn_pgdata/_data',
    start: 'copied in from the image, with its owner',
    note: 'A plain word is the name of a volume. Docker decides where it is, and Compose finds it again by that name.',
  },
  path: {
    yaml: `- ./pgdata:${TARGET}`,
    kind: 'bind mount',
    host: './pgdata, next to compose.yaml',
    start: 'nothing: you see what the host folder has',
    note: 'A dot or a slash in front makes it a path on the host. Two characters decide between a volume and a folder that you look after yourself.',
  },
  none: {
    yaml: `- ${TARGET}`,
    kind: 'anonymous volume',
    host: '/var/lib/docker/volumes/4be19c…/_data',
    start: 'copied in from the image, with its owner',
    note: 'Without a left side Docker makes up a long random name. The files are safe for now, but hard to find again.',
  },
}

// ---------- 3. Volumes without a name pile up ----------

export interface PileState {
  /** Volumes made so far; the last one is in use. */
  made: number
  /** Volumes removed by prune: all but the last one at that moment. */
  pruned: number
}
export type PileEvent = { type: 'replace' } | { type: 'prune' }
export const VOLUME_IDS = ['3ad5f0…', '81c27e…', 'c9f04b…', '5e6d11…', 'f2a873…']
export const leftBehind = (s: PileState) => s.made - 1 - s.pruned

export const PILE: Machine<PileState, PileEvent> = {
  initial: { made: 1, pruned: 0 },
  intro:
    'cache was started with docker run and no -v. The Redis image declares VOLUME /data, so Docker made a volume for it.',
  step(s, e) {
    if (e.type === 'prune')
      return leftBehind(s) === 0
        ? null
        : {
            state: { ...s, pruned: s.made - 1 },
            note: 'prune deletes every volume without a name that no container uses. The files in them are gone for good, so look inside first.',
          }
    if (s.made >= VOLUME_IDS.length) return null
    const after = { ...s, made: s.made + 1 }
    return {
      state: after,
      note: `docker rm deletes the container, not its volume, and the new container gets a new one. ${leftBehind(after) === 1 ? 'One volume is' : `${leftBehind(after)} volumes are`} left behind and still ${leftBehind(after) === 1 ? 'uses' : 'use'} disk space.`,
    }
  },
  next: () => null,
}

// ---------- 4. tmpfs is memory ----------

export const LIMIT_MB = 512
export const APP_MB = 200
export const memory = (fileMb: number) => ({
  used: APP_MB + fileMb,
  killed: APP_MB + fileMb > LIMIT_MB,
})

// ---------- 5. Who owns a volume ----------

export interface OwnerState {
  version: 0 | 1 | 2
  volume: { owner: number; file: boolean } | null
}
export type OwnerEvent = { type: 'v1' } | { type: 'v2' } | { type: 'chown' }
export const canWrite = (s: OwnerState) =>
  s.volume !== null && (s.version === 1 || s.volume.owner === 10001)

export const OWNER: Machine<OwnerState, OwnerEvent> = {
  initial: { version: 0, volume: null },
  intro:
    'v1 of the app runs as root. v2 runs as user 10001, and its image gives /data/reports to 10001. Start v2 on a new volume, or v1 first and then v2.',
  step(s, e) {
    switch (e.type) {
      case 'v1':
        return s.version !== 0
          ? null
          : {
              state: { version: 1, volume: { owner: 0, file: true } },
              note: 'The new volume copies the owner of the folder in the image: 0. The app is root and writes its first report.',
            }
      case 'v2':
        if (s.version === 2) return null
        return s.volume
          ? {
              state: { ...s, version: 2 },
              note: 'The volume already has files, so nothing is copied from the image and the owner stays 0. User 10001 gets: Permission denied.',
            }
          : {
              state: { version: 2, volume: { owner: 10001, file: true } },
              note: 'The new volume is empty, so Docker copies the owner of the folder in the image: 10001. The app can write.',
            }
      case 'chown':
        return s.version !== 2 || canWrite(s) || !s.volume
          ? null
          : {
              state: { ...s, volume: { ...s.volume, owner: 10001 } },
              note: 'A container that runs once as root gives the files to 10001. The image was right all along; only the old volume had to change.',
            }
    }
  },
  next: () => null,
}
