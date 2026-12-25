// Small views for "Images, layers and the build cache". Facts:
// - Shared layers: https://docs.docker.com/engine/storage/drivers/#images-and-layers
// - Tags and digests: https://docs.docker.com/build/building/best-practices/#pin-base-image-versions
// - What the cache compares: https://docs.docker.com/build/cache/invalidation/ (COPY: a checksum
//   of the files without their modification time; RUN: the command text)
// - Build context: https://docs.docker.com/build/concepts/context/#dockerignore-files
// - Whiteouts: https://docs.docker.com/engine/storage/drivers/overlayfs-driver/
// Names, sizes, times and digests are example values.
import type { Machine } from '../kit/sim'

// ---------- 1. Two images on one base ----------

export type ImageName = 'learn-api' | 'learn-worker'
export interface LayerInfo {
  id: string
  what: string
  mb: number
}
const BASE: LayerInfo = { id: 'b5f2…', what: 'python:3.12.16-slim', mb: 125 }
export const IMAGES: Record<ImageName, readonly LayerInfo[]> = {
  'learn-api': [BASE, { id: '07ce…', what: 'packages of the api', mb: 95 }],
  'learn-worker': [BASE, { id: 'e913…', what: 'packages of the worker', mb: 140 }],
}
export interface StoreState {
  images: readonly ImageName[]
}
export type StoreEvent = { type: 'pull' | 'remove'; image: ImageName }
export function stored(s: StoreState) {
  const ids = new Map(s.images.flatMap((i) => IMAGES[i].map((l) => [l.id, l] as const)))
  return [...ids.values()].map((l) => ({
    ...l,
    users: s.images.filter((i) => IMAGES[i].includes(l)),
  }))
}
const megabytes = (layers: readonly LayerInfo[]) => layers.reduce((n, l) => n + l.mb, 0)
export const diskMb = (s: StoreState) => megabytes(stored(s))

export const STORE: Machine<StoreState, StoreEvent> = {
  initial: { images: [] },
  intro: 'Two images are built on the same base. Pull both and compare what is downloaded.',
  step(s, { type, image }) {
    const has = s.images.includes(image)
    if (type === 'pull') {
      if (has) return null
      const here = new Set(stored(s).map((l) => l.id))
      const fresh = IMAGES[image].filter((l) => !here.has(l.id))
      const known = IMAGES[image].length - fresh.length
      return {
        state: { images: [...s.images, image] },
        note:
          known === 0
            ? `Nothing of ${image} is on this host, so both layers are downloaded: ${megabytes(fresh)} MB.`
            : `Docker compares the hashes of the layers. The base is already here, so only ${megabytes(fresh)} MB are downloaded.`,
      }
    }
    if (!has) return null
    const after = { images: s.images.filter((i) => i !== image) }
    return {
      state: after,
      note:
        after.images.length > 0
          ? `Only the layer that nobody else uses is deleted. The base stays, because ${after.images[0]} needs it.`
          : 'No image uses these layers any more, so all of them are deleted.',
    }
  },
  next: () => null,
}

// ---------- 2. A tag that moved ----------

export type Ref = 'tag' | 'digest'
type Build = 'first' | 'second'
export const DIGEST: Record<Build, string> = { first: 'sha256:5f1c…', second: 'sha256:b07e…' }
export interface TagState {
  /** The build the tag points at in the registry. */
  tag: Build
  vm1: Build | null
  vm2: Build | null
}
export type TagEvent = { type: 'vm1' } | { type: 'vm2' } | { type: 'push' }
export const imageLine = (ref: Ref) =>
  ref === 'tag' ? 'image: billing:1.4' : `image: billing@${DIGEST.first}`

export const tagMachine = (ref: Ref): Machine<TagState, TagEvent> => ({
  initial: { tag: 'first', vm1: null, vm2: null },
  intro:
    'Two servers get the same line of configuration. Deploy to vm-1, then see what can happen before vm-2.',
  step(s, e) {
    if (e.type === 'push')
      return s.tag === 'second'
        ? null
        : {
            state: { ...s, tag: 'second' },
            note: 'Somebody fixes something and pushes billing:1.4 again. The name now points at another image. The first one still exists under its digest.',
          }
    const pulled = ref === 'tag' ? s.tag : 'first'
    if (s[e.type] === pulled) return null
    const state = { ...s, [e.type]: pulled }
    const other = e.type === 'vm1' ? state.vm2 : state.vm1
    return {
      state,
      note:
        ref === 'digest'
          ? 'The digest names the content itself, so the server gets exactly this image, whatever happened to the tag.'
          : other !== null && other !== pulled
            ? 'Same line, another image. Both servers say billing:1.4, and they run different code.'
            : `The server pulls the image: it asks the registry what billing:1.4 is now, and gets ${DIGEST[pulled]}.`,
    }
  },
  next: () => null,
})

// ---------- 3. What the cache compares ----------

/** A short hash of the text, so equal inputs have equal keys and others do not. */
export function shortHash(text: string): string {
  let h = 0x811c9dc5
  for (const ch of text) h = Math.imul(h ^ (ch.codePointAt(0) ?? 0), 0x01000193) >>> 0
  return h.toString(16).padStart(8, '0').slice(0, 6)
}
export type KeyChange = 'touch' | 'edit' | 'run'
interface Inputs {
  file: string
  time: string
  run: string
}
const BEFORE: Inputs = {
  file: 'LIMIT = 10',
  time: 'Mon 09:12',
  run: 'pip install -r src/req.txt',
}
export const AFTER: Record<KeyChange, Inputs> = {
  touch: { ...BEFORE, time: 'Tue 16:40' },
  edit: { ...BEFORE, file: 'LIMIT = 20', time: 'Tue 16:40' },
  run: { ...BEFORE, run: 'pip install --no-cache-dir -r src/req.txt' },
}
export function cacheKeys(change: KeyChange) {
  const now = AFTER[change]
  const copySame = shortHash(BEFORE.file) === shortHash(now.file)
  const runSame = BEFORE.run === now.run
  return {
    copy: { before: shortHash(BEFORE.file), now: shortHash(now.file), hit: copySame },
    run: { text: now.run, same: runSame, hit: copySame && runSame },
    time: { before: BEFORE.time, now: now.time },
  }
}

// ---------- 4. Reading the build output ----------

export type GoChange = 'code' | 'module' | 'nothing'
const GO_STEPS = [
  { text: 'COPY go.mod go.sum ./', input: 'module', s: 0.1 },
  { text: 'RUN go mod download', input: null, s: 38 },
  { text: 'COPY . .', input: 'code', s: 0.1 },
  { text: 'RUN go build -o /app', input: null, s: 9.4 },
] as const
export function goBuild(change: GoChange) {
  // A module is added to go.mod, which COPY . . takes along too.
  const first = GO_STEPS.findIndex((s) => s.input === change)
  return GO_STEPS.map((step, i) => ({
    text: `[${i + 2}/5] ${step.text}`,
    cached: first === -1 || i < first,
    seconds: step.s,
  }))
}
export const buildSeconds = (change: GoChange) =>
  Math.round(goBuild(change).reduce((n, s) => n + (s.cached ? 0 : s.seconds), 0) * 10) / 10

// ---------- 5. What is sent to the builder ----------

export const FOLDER = [
  { path: '.git', mb: 180, pattern: '.git' },
  { path: 'node_modules', mb: 420, pattern: 'node_modules' },
  { path: 'test-data', mb: 900, pattern: 'test-data' },
  { path: 'manual.pdf', mb: 35, pattern: '*.pdf' },
  { path: 'src and package.json', mb: 2, pattern: null },
] as const
export const PATTERNS = ['.git', 'node_modules', 'test-data', '*.pdf'] as const
export type Pattern = (typeof PATTERNS)[number]
export const isSent = (f: (typeof FOLDER)[number], ignored: ReadonlySet<Pattern>) =>
  f.pattern === null || !ignored.has(f.pattern)
export const contextMb = (ignored: ReadonlySet<Pattern>) =>
  FOLDER.reduce((n, f) => n + (isSent(f, ignored) ? f.mb : 0), 0)

// ---------- 6. A deleted file, seen from two sides ----------

export interface LookState {
  listed: boolean
  unpacked: boolean
}
export type LookEvent = { type: 'list' } | { type: 'unpack' }
export const LOOK: Machine<LookState, LookEvent> = {
  initial: { listed: false, unpacked: false },
  intro: 'The image is built, and the last RUN deleted the key. Look for it in two ways.',
  step(s, e) {
    if (e.type === 'list')
      return s.listed
        ? null
        : {
            state: { ...s, listed: true },
            note: 'A container shows all layers on top of each other. The mark in the upper layer hides the key, so it seems to be gone.',
          }
    return s.unpacked
      ? null
      : {
          state: { ...s, unpacked: true },
          note: 'An image is a set of archives, one for each layer. Unpacked one by one, the archive of the COPY has the key. Anybody who can pull the image can do this.',
        }
  },
  next: () => null,
}
