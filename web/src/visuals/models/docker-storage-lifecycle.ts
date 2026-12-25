// Where the files of an app are, and which command takes them away. Facts:
// - Writable layer and copy_up: https://docs.docker.com/engine/storage/drivers/overlayfs-driver/
//   (the first write to a file of the image copies the whole file up; the layer goes with the
//   container).
// - up recreates containers when the image or the settings change, and keeps mounted volumes:
//   https://docs.docker.com/reference/cli/docker/compose/up/
// - down removes containers but no volumes; -v removes the named volumes of the project and the
//   anonymous volumes attached to its containers. An anonymous volume left behind by an earlier
//   down is attached to nothing. https://docs.docker.com/reference/cli/docker/compose/down/
// - tmpfs is removed when the container stops: https://docs.docker.com/engine/storage/tmpfs/
// The names of anonymous volumes are shortened examples (real ones have 64 characters).
import type { Machine, Outcome } from '../kit/sim'
import { predictOnce, type Asked, type PredictEvent } from './predict-once'

export type Storage = 'layer' | 'named' | 'bind' | 'tmpfs' | 'anonymous'
export type Files = readonly number[]
export interface AnonymousVolume {
  name: string
  files: Files
  /** The container that uses it; null once it is left behind. */
  container: number | null
}
export interface Container {
  id: number
  /** The app's own files that were copied up and changed. */
  edited: boolean
  /** Uploads in the writable layer. */
  layer: Files
  /** Uploads in memory. */
  memory: Files
}
type Act = 'upload' | 'edit' | 'restart' | 'recreate' | 'down' | 'up' | 'down-v'
export interface State {
  container: Container | null
  /** Containers made so far. */
  made: number
  /** Uploads so far, kept or lost. */
  sent: number
  /** The named volume; null while it does not exist. */
  named: Files | null
  host: Files
  anonymous: readonly AnonymousVolume[]
  done: readonly Act[]
}
export interface Event {
  type: Act
}

const ANONYMOUS_NAMES = ['f37ff873…', '9c0142be…', 'b2d8a650…', '71e5c39d…', 'e80f16a4…']
/** Names that look random, however many volumes the learner leaves behind. */
const volumeName = (n: number) =>
  ANONYMOUS_NAMES[n] ?? `${(Math.imul(n, 0x9e3779b1) >>> 0).toString(16).padStart(8, '0')}…`
export const MAX_UPLOADS = 6

export function code(storage: Storage): string[] {
  const head = ['services:', '  app:', '    image: learn-app:1.4']
  switch (storage) {
    case 'layer':
      return [...head, '    # nothing mounted']
    case 'named':
      return [...head, '    volumes:', '      - uploads:/data/uploads', 'volumes:', '  uploads: {}']
    case 'bind':
      return [...head, '    volumes:', '      - ./uploads:/data/uploads']
    case 'tmpfs':
      return [...head, '    tmpfs: [/data/uploads]']
    case 'anonymous':
      return [
        ...head,
        '    # nothing mounted, but its',
        '    # Dockerfile has',
        '    # VOLUME /data/uploads',
      ]
  }
}
export const STORAGE_LINES: Record<Storage, readonly number[]> = {
  layer: [3],
  named: [3, 4],
  bind: [3, 4],
  tmpfs: [3],
  anonymous: [3, 4, 5],
}

const attached = (s: State) => s.anonymous.find((v) => v.container === s.container?.id)

/** The uploads the app can see now. */
export function visible(storage: Storage, s: State): Files {
  if (!s.container) return []
  switch (storage) {
    case 'layer':
      return s.container.layer
    case 'tmpfs':
      return s.container.memory
    case 'named':
      return s.named ?? []
    case 'bind':
      return s.host
    case 'anonymous':
      return attached(s)?.files ?? []
  }
}

/** Uploads that are nowhere any more. */
export const lost = (s: State) =>
  s.sent -
  new Set([
    ...(s.container?.layer ?? []),
    ...(s.container?.memory ?? []),
    ...(s.named ?? []),
    ...s.host,
    ...s.anonymous.flatMap((v) => v.files),
  ]).size

function create(storage: Storage, s: State): State {
  const id = s.made + 1
  const old = attached(s)
  return {
    ...s,
    made: id,
    container: { id, edited: false, layer: [], memory: [] },
    named: storage === 'named' ? (s.named ?? []) : null,
    anonymous:
      storage !== 'anonymous'
        ? []
        : old
          ? s.anonymous.map((v) => (v === old ? { ...v, container: id } : v))
          : [
              ...s.anonymous,
              {
                name: volumeName(s.made),
                files: [],
                container: id,
              },
            ],
  }
}

const EMPTY: State = {
  container: null,
  made: 0,
  sent: 0,
  named: null,
  host: [],
  anonymous: [],
  done: [],
}

const WHERE: Record<Storage, string> = {
  layer: 'Nothing is mounted there, so the file goes to the writable layer of this container',
  named: 'The folder is the volume, so the file is outside the container',
  bind: 'The folder is a folder of the host, so the file is outside the container',
  tmpfs: 'The folder is in memory, so the file goes there and not into a layer',
  anonymous:
    'The image declares a VOLUME there, so Docker made a volume without a name, and the file goes there',
}

const uploads = (n: number) => `${n} upload${n === 1 ? '' : 's'}`

function apply(storage: Storage, s: State, type: Act): Outcome<State> | null {
  const c = s.container
  const had = visible(storage, s).length
  switch (type) {
    case 'upload': {
      if (!c || s.sent >= MAX_UPLOADS) return null
      const n = s.sent + 1
      const put = (files: Files) => [...files, n]
      return {
        state: {
          ...s,
          sent: n,
          container: {
            ...c,
            layer: storage === 'layer' ? put(c.layer) : c.layer,
            memory: storage === 'tmpfs' ? put(c.memory) : c.memory,
          },
          named: storage === 'named' ? put(s.named ?? []) : s.named,
          host: storage === 'bind' ? put(s.host) : s.host,
          anonymous: s.anonymous.map((v) =>
            v.container === c.id ? { ...v, files: put(v.files) } : v,
          ),
        },
        note: `A user uploads photo-${n}.jpg. ${WHERE[storage]}.`,
      }
    }
    case 'edit':
      return !c || c.edited
        ? null
        : {
            state: { ...s, container: { ...c, edited: true } },
            note: 'Somebody changes app.conf inside the container. The image is read-only, so the whole file is first copied up into the writable layer, and the copy is changed. This is copy-on-write.',
          }
    case 'restart':
      return !c
        ? null
        : {
            state: { ...s, container: { ...c, memory: [] } },
            note: `The process stops and starts in the same container, so the writable layer stays. A reboot of the VM does not delete the container either.${storage === 'tmpfs' ? ` Memory is emptied on every stop: the app sees no uploads now.` : ''}`,
          }
    case 'recreate': {
      if (!c) return null
      const next = create(storage, s)
      const now = visible(storage, next).length
      return {
        state: next,
        note: `A new image means a new container. The old one is deleted, with its writable layer${c.edited ? ' and the changed app.conf' : ''}. ${
          had === 0
            ? 'There were no uploads to lose.'
            : now === had
              ? `The app still sees ${uploads(had)}: ${storage === 'bind' ? 'the host folder is' : 'the volume is'} mounted again.`
              : `${uploads(had)} went with it.`
        }`,
      }
    }
    case 'down': {
      if (!c) return null
      const next: State = {
        ...s,
        container: null,
        anonymous: s.anonymous.map((v) => ({ ...v, container: null })),
      }
      return {
        state: next,
        note: `The container is deleted, with its writable layer. ${
          storage === 'layer' || storage === 'tmpfs'
            ? had === 0
              ? 'There were no uploads to lose.'
              : `${uploads(had)} went with it.`
            : storage === 'named'
              ? 'down keeps the volume uploads.'
              : storage === 'bind'
                ? 'Docker does not touch the host folder.'
                : 'The volume without a name stays, but nothing points to it any more.'
        }`,
      }
    }
    case 'up': {
      if (c) return null
      const next = create(storage, s)
      const left = s.anonymous.reduce((n, v) => n + v.files.length, 0)
      const now = visible(storage, next).length
      return {
        state: next,
        note: `A new container starts from the image. ${
          storage === 'anonymous'
            ? `It gets a new, empty volume. Compose has no name by which to find the old one${left > 0 ? `, which still holds ${uploads(left)}` : ''}.`
            : now > 0
              ? `The app sees ${uploads(now)} again.`
              : 'The app sees no uploads.'
        }`,
      }
    }
    case 'down-v': {
      if (!c && s.named === null) return null
      const mine = attached(s)
      const stay = s.anonymous.filter((v) => v !== mine)
      return {
        state: { ...s, container: null, named: null, anonymous: stay },
        note: `${c ? 'The container is deleted, with its writable layer, and -v' : 'There is no container left, but -v'} ${
          storage === 'named'
            ? `also deletes the volume uploads${(s.named?.length ?? 0) > 0 ? ` with ${uploads(s.named?.length ?? 0)}. Only a backup brings them back` : ''}`
            : storage === 'anonymous'
              ? `also deletes the volume attached to it.${stay.length > 0 ? ' Volumes left behind earlier stay' : ' Nothing is left'}`
              : storage === 'bind'
                ? 'deletes volumes. A bind mount is not a volume: the host folder stays'
                : `has no volume to delete. ${had === 0 ? 'There were no uploads to lose' : `${uploads(had)} went with it`}`
        }.`,
      }
    }
  }
}

export const ALL_UPLOADS = 'All of them'
export const NO_UPLOADS = 'None of them'
const ORDER: readonly Act[] = ['upload', 'edit', 'restart', 'recreate', 'down', 'down-v']

export function storageMachine(storage: Storage): Machine<Asked<State>, Event | PredictEvent> {
  const next = (s: State): Event | null => {
    if (!s.container) return { type: 'up' }
    // Something to lose makes the next command worth watching.
    const last = s.done.at(-1)
    if (visible(storage, s).length === 0 && s.sent < 3 && s.done.length > 0 && last !== 'down-v')
      if (!s.done.includes('down-v')) return { type: 'upload' }
    const type = ORDER.find((t) => !s.done.includes(t))
    return type ? { type } : null
  }
  const machine: Machine<State, Event> = {
    initial: create(storage, EMPTY),
    intro:
      'One app in one container. Press Forward to upload a photo, then run Compose commands, and watch which box each file is in.',
    step(s, { type }) {
      const out = apply(storage, s, type)
      return out && { ...out, state: { ...out.state, done: [...new Set([...s.done, type])] } }
    },
    next,
  }
  return predictOnce(machine, {
    place: 'container',
    ask(s, after) {
      const now = visible(storage, s).length
      if (now === 0 || s.done.includes('recreate') || next(s)?.type !== 'recreate') return null
      const then = after({ type: 'recreate' })
      return {
        text: `The app sees ${uploads(now)}. You deploy a new image, so Compose recreates the container. What does the app see then?`,
        options: [ALL_UPLOADS, NO_UPLOADS],
        answer: then && visible(storage, then).length > 0 ? ALL_UPLOADS : NO_UPLOADS,
        why: 'Only what is outside the container outlives it.',
      }
    },
    decides: (e) => e.type === 'recreate',
  })
}
