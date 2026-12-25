// Small models for the Learn steps of op5-gitops/04. Sources:
// https://kubectl.docs.kubernetes.io/references/kustomize/kustomization/ (patches, images,
// configMapGenerator). Which objects a target hits, the swapped images and the hash suffixes
// were produced with kubectl kustomize. The geo services are examples.
import type { Machine } from '../kit/sim'

// ---------- 1. One base, two results ----------

export interface Edits {
  /** The base has a memory limit. */
  limit: boolean
  stagingReplicas: number
}
export const built = ({ limit, stagingReplicas }: Edits) =>
  (['staging', 'prod'] as const).map((env) => ({
    env,
    replicas: env === 'staging' ? stagingReplicas : 4,
    memory: limit ? 'limit 256Mi' : 'no limit',
  }))

// ---------- 2. What a target hits ----------

export interface Target {
  kind?: string
  name?: string
}
export const OBJECTS = [
  { kind: 'Deployment', name: 'geo-api' },
  { kind: 'Deployment', name: 'geo-worker' },
  { kind: 'Service', name: 'geo-api' },
] as const
/** Kustomize reads the fields as regular expressions that must match the whole value. */
export const hits = (t: Target, o: (typeof OBJECTS)[number]) =>
  (['kind', 'name'] as const).every((f) => {
    const want = t[f]
    return want === undefined || new RegExp(`^(?:${want})$`).test(o[f])
  })
export const TARGETS = {
  both: { label: '{kind: Deployment}', target: { kind: 'Deployment' } },
  one: {
    label: '{kind: Deployment, name: geo-worker}',
    target: { kind: 'Deployment', name: 'geo-worker' },
  },
  name: { label: '{name: geo-api}', target: { name: 'geo-api' } },
} as const satisfies Record<string, { label: string; target: Target }>
export type TargetId = keyof typeof TARGETS

// ---------- 3. The images field ----------

export const IMAGES = [
  { where: 'initContainer warm-cache', name: 'ghcr.io/acme/geo-api', tag: '2.3.0' },
  { where: 'container api', name: 'ghcr.io/acme/geo-api', tag: '2.3.0' },
  { where: 'container log-shipper', name: 'ghcr.io/acme/log-shipper', tag: '1.4.1' },
] as const

export const ENTRIES = {
  tag: {
    label: 'geo-api, newTag',
    name: 'ghcr.io/acme/geo-api',
    becomes: ':2.4.0',
    line: 'newTag: 2.4.0',
  },
  digest: {
    label: 'geo-api, digest',
    name: 'ghcr.io/acme/geo-api',
    becomes: '@sha256:4d1f…',
    line: 'digest: sha256:4d1f…',
  },
  other: {
    label: 'log-shipper, newTag',
    name: 'ghcr.io/acme/log-shipper',
    becomes: ':1.5.0',
    line: 'newTag: 1.5.0',
  },
} as const
export type EntryId = keyof typeof ENTRIES

export const swapped = (id: EntryId) =>
  IMAGES.map((i) => {
    const hit = i.name === ENTRIES[id].name
    return {
      where: i.where,
      hit,
      image: `${i.name.replace('ghcr.io/acme/', '')}${hit ? ENTRIES[id].becomes : `:${i.tag}`}`,
    }
  })

// ---------- 4. A name made from the data ----------

export const VERSIONS = [
  { value: 5, hash: 'g6tt4h7tdt' },
  { value: 10, hash: 'bm8hhf94fc' },
  { value: 20, hash: '6fgd7m8td9' },
] as const
export interface ConfigState {
  /** Index in VERSIONS: what the overlay generates, and what the pods started with. */
  wanted: number
  pods: number
}
export type ConfigEvent = { type: 'change' | 'back' | 'roll' }
const at = (i: number) => VERSIONS[i % VERSIONS.length] ?? VERSIONS[0]
export const version = at

export const CONFIG: Machine<ConfigState, ConfigEvent> = {
  initial: { wanted: 0, pods: 0 },
  intro:
    'The generated ConfigMap has a hash of its data in its name. Change the value and compare the names.',
  next: () => null,
  step(s, { type }) {
    if (type === 'roll') {
      if (s.wanted === s.pods) return null
      return {
        state: { ...s, pods: s.wanted },
        note: `The pods were replaced. The new ones started with CACHE_MIN=${at(s.wanted).value}.`,
      }
    }
    const wanted =
      type === 'change' ? (s.wanted + 1) % VERSIONS.length : (s.wanted + 2) % VERSIONS.length
    const same = wanted === s.pods
    return {
      state: { ...s, wanted },
      note: `CACHE_MIN=${at(wanted).value} gives the suffix ${at(wanted).hash}. ${
        same
          ? 'That is the name the pods already use: the same data always gives the same name.'
          : 'The Deployment now names another ConfigMap, so its pod template changed and Kubernetes starts a rollout.'
      }`,
    }
  },
}

// ---------- 5. A tag moves from folder to folder ----------

export interface PromotionState {
  /** Build numbers in the overlays. */
  dev: number
  staging: number
  prod: number
}
export type PromotionEvent = { type: 'build' | 'staging' | 'prod' }
export const buildTag = (n: number) => `2.${n}.0`

export const PROMOTION: Machine<PromotionState, PromotionEvent> = {
  initial: { dev: 4, staging: 4, prod: 3 },
  intro: 'One branch, three folders. Each overlay names the geo-api tag that its environment runs.',
  next: () => null,
  step(s, { type }) {
    if (type === 'build')
      return {
        state: { ...s, dev: s.dev + 1 },
        note: `CI built ${buildTag(s.dev + 1)} and changed one line in overlays/dev. Staging and prod do not notice.`,
      }
    const [to, tag, old] =
      type === 'staging' ? ['staging', s.dev, s.staging] : ['prod', s.staging, s.prod]
    if (tag === old) return null
    return {
      state: { ...s, [type]: tag },
      note: `A pull request copies one line: ${buildTag(tag)} replaces ${buildTag(old)} in overlays/${to}. It is the image that already ran in ${type === 'staging' ? 'dev' : 'staging'}, not a new build.`,
    }
  },
}
