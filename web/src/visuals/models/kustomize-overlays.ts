// The orders-api overlays for dev and prod, built from one base. Names and hash suffixes
// were produced by kubectl kustomize (Kustomize v5.8.1): a configMapGenerator appends a hash
// of the data to the name and rewrites references to it, so a config change changes the
// Deployment and rolls its pods. A plain ConfigMap changes in place and pods keep the old
// environment until they restart.
export type Env = 'dev' | 'prod'

export interface Settings {
  env: Env
  generator: boolean
}

export interface Build {
  name: string
  replicas: number
  image: string
  config: string
  why: string
  line: number
}

const ENV = {
  dev: {
    replicas: 1,
    tag: '9f3c2e1',
    level: 'debug',
    next: 'info',
    hash: '47668c6k28',
    nextHash: 'hf678c7m2b',
  },
  prod: {
    replicas: 3,
    tag: '8a1b0c2',
    level: 'warn',
    next: 'error',
    hash: 'dfk4bdbtkk',
    nextHash: '68d5cgcdf4',
  },
} as const

export function code(s: Settings, changed: boolean): string[] {
  const e = ENV[s.env]
  const level = changed ? e.next : e.level
  const lines = [
    'resources: [../../base]',
    'namespace: orders',
    'patches:',
    '  - target: {kind: Deployment, name: orders-api}',
    '    patch: |',
    '      - op: replace',
    '        path: /spec/replicas',
    `        value: ${e.replicas}`,
    'images:',
    `  - {name: ghcr.io/acme/orders-api, newTag: ${e.tag}}`,
  ]
  return s.generator
    ? [
        ...lines,
        'configMapGenerator:',
        '  - name: orders-config',
        '    behavior: merge',
        `    literals: [LOG_LEVEL=${level}]`,
      ]
    : [
        ...lines,
        '# orders-config: a plain ConfigMap in configmap.yaml',
        `#   data: {LOG_LEVEL: ${level}}`,
      ]
}

export function builds(s: Settings): Build[] {
  const e = ENV[s.env]
  const cfg = (hash: string, level: string) =>
    s.generator
      ? `orders-config-${hash} (LOG_LEVEL=${level})`
      : `orders-config (LOG_LEVEL=${level})`
  const base = { replicas: 1, image: 'orders-api:1.0.0', config: 'orders-config (LOG_LEVEL=info)' }
  const patched = { ...base, replicas: e.replicas }
  const imaged = { ...patched, image: `orders-api:${e.tag}` }
  const configured = { ...imaged, config: cfg(e.hash, e.level) }
  const last = s.generator ? 13 : 11
  return [
    {
      name: 'base',
      ...base,
      why: 'The shared base: one replica, the 1.0.0 image and the default config',
      line: 0,
    },
    {
      name: 'patch',
      ...patched,
      why: `The ${s.env} patch sets replicas to ${e.replicas}; everything else comes from the base`,
      line: 7,
    },
    {
      name: 'images',
      ...imaged,
      why: `images swaps the tag to ${e.tag} without touching the YAML of the base`,
      line: 9,
    },
    {
      name: 'config',
      ...configured,
      why: s.generator
        ? `The generator names the ConfigMap after a hash of its data, and the Deployment points at that name`
        : 'A plain ConfigMap keeps the same name whatever its data',
      line: last,
    },
    {
      name: `change LOG_LEVEL to ${e.next}`,
      ...imaged,
      config: cfg(e.nextHash, e.next),
      why: s.generator
        ? `New data gives a new name, so the Deployment changes and its pods roll with LOG_LEVEL=${e.next}`
        : `The ConfigMap changes in place; the Deployment does not, so running pods keep LOG_LEVEL=${e.level} until they restart`,
      line: last,
    },
  ]
}
