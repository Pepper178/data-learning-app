// Small models for the Learn steps of op5-gitops/03. Sources: https://helm.sh/docs/ (chart
// template guide: values files, "Deleting a default key"; helm lint; helm template) and
// https://argo-cd.readthedocs.io/en/stable/user-guide/multiple_sources/ and .../helm/ . The
// merge results and the lint error were checked with helm v3.22.1. The geo-api chart, its
// versions and its values are examples.

export type Value = string | number | null | readonly Value[] | { readonly [key: string]: Value }
export type Values = { readonly [key: string]: Value }

const isMap = (v: Value | undefined): v is Values =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** Helm's merge: maps key by key, null deletes a key, everything else is replaced whole. */
export function merge(below: Values, above: Values): Values {
  const kept = Object.entries(below).filter(([key]) => !(key in above))
  const set = Object.entries(above)
    .filter(([, value]) => value !== null)
    .map(([key, value]): [string, Value] => {
      const old = below[key]
      return [key, isMap(value) && isMap(old) ? merge(old, value) : value]
    })
  return Object.fromEntries([...kept, ...set])
}

const flow = (v: Value): string =>
  Array.isArray(v)
    ? `[${v.map(flow).join(', ')}]`
    : isMap(v)
      ? `{${Object.entries(v)
          .map(([k, x]) => `${k}: ${flow(x)}`)
          .join(', ')}}`
      : String(v)
export const yaml = (v: Values) => Object.entries(v).map(([k, x]) => `${k}: ${flow(x)}`)

// ---------- 1. Holes in a template ----------

export const TEMPLATE = [
  'kind: Deployment',
  'spec:',
  '  replicas: {{ .Values.replicas }}',
  '  # in the container',
  '  image: geo-api:{{ .Values.tag }}',
]
export const render = (values: Values) =>
  TEMPLATE.map((line) =>
    line.replace(/\{\{ \.Values\.(\w+) \}\}/g, (_, key: string) => flow(values[key] ?? '')),
  )

// ---------- 2. Merging one layer ----------

export const CHART: Values = {
  labels: { team: 'geo', tier: 'api' },
  args: ['--port=8080', '--metrics'],
}
export type Layer = 'map' | 'list' | 'null'
export const LAYERS: Record<Layer, { label: string; values: Values; why: string }> = {
  map: {
    label: 'a key in a map',
    values: { labels: { env: 'staging' } },
    why: 'labels is a map, so the new key joins the two that were there.',
  },
  list: {
    label: 'a list',
    values: { args: ['--debug'] },
    why: 'args is a list, so the new one replaces it whole. The app loses its port setting.',
  },
  null: {
    label: 'null',
    values: { labels: { tier: null } },
    why: 'null deletes a default key. Leaving the key out would keep the default.',
  },
}

// ---------- 3. Which gate catches which mistake ----------

export type Mistake = 'brace' | 'type' | 'value'
export const MISTAKES: Record<Mistake, string> = {
  brace: 'A brace is missing',
  type: 'replicas: three',
  value: 'memory: 5Mi, not 512Mi',
}
export const GATES = [
  { name: 'helm lint', catches: 'brace', finds: 'parse error in the template' },
  { name: 'kubeconform -strict', catches: 'type', finds: 'replicas must be a number' },
  { name: 'A person reads the diff', catches: 'value', finds: '512Mi became 5Mi' },
] as const satisfies readonly { name: string; catches: Mistake; finds: string }[]

export function gates(mistake: Mistake) {
  const at = GATES.findIndex((g) => g.catches === mistake)
  return GATES.map((g, i) => ({
    name: g.name,
    result:
      i < at ? ('passes' as const) : i === at ? ('stops it' as const) : ('not reached' as const),
    finds: i === at ? g.finds : '',
  }))
}

// ---------- 4. A renamed key ----------

/** The level the chart renders: version 2 reads logLevel, version 3 reads log.level. */
export function logLevel(major: 2 | 3, values: Values): string {
  const chart: Values = major === 2 ? { logLevel: 'info' } : { log: { level: 'info' } }
  const all = merge(chart, values)
  const level = major === 2 ? all['logLevel'] : isMap(all['log']) ? all['log']['level'] : undefined
  return flow(level ?? '')
}
export const OLD_KEY: Values = { logLevel: 'warn' }
export const NEW_KEY: Values = { log: { level: 'warn' } }

// ---------- 5. Where a values file is looked up ----------

export const CHART_PATH = '.charts/airflow'
export const REPO_FILES = [
  '.charts/airflow/values.yaml',
  'values/base/airflow.yaml',
  'values/dev/airflow.yaml',
]

/** The path in the repository that an entry of valueFiles means. */
export function lookUp(entry: string): { path: string; found: boolean } {
  const path = entry.startsWith('$values/')
    ? entry.slice('$values/'.length)
    : `${CHART_PATH}/${entry}`
  return { path, found: REPO_FILES.includes(path) }
}
