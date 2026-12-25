// Where the value of a bundle variable comes from, and what a target changes in the shared
// definition. Checked against https://docs.databricks.com/aws/en/dev-tools/bundles/variables
// (first match wins: --var, BUNDLE_VAR_<name>, .databricks/bundle/<target>/variable-overrides.json,
// the target's variables, the default) and .../dev-tools/bundles/settings (a target inherits what
// it does not override). Values are examples.
import type { Machine, Outcome } from '../kit/sim'
import { predictOnce } from './predict-once'

export type Target = 'test' | 'prod' | 'dev'

export const PLACES = [
  { id: 'cli', name: '--var on the command', value: 'sandbox' },
  { id: 'env', name: 'BUNDLE_VAR_catalog', value: 'ci_tmp' },
  { id: 'file', name: 'variable-overrides.json', value: 'ana_dev' },
  { id: 'target', name: 'target variables', value: '' },
  { id: 'default', name: 'default', value: 'dev' },
] as const
export type Place = (typeof PLACES)[number]['id']
export type Setting = 'cli' | 'env' | 'file'

export interface VarState {
  target: Target
  set: Record<'cli' | 'env', boolean>
  /** Targets with an overrides file: its path is .databricks/bundle/<target>/. */
  files: readonly Target[]
  /** Places looked at so far. */
  looked: number
  value: string | null
}

export type VarEvent =
  { type: 'target'; target: Target } | { type: 'set'; place: Setting } | { type: 'look' }

export const isSet = (s: VarState, place: Setting) =>
  place === 'file' ? s.files.includes(s.target) : s.set[place]

/** The value a place holds for this target, or null if it says nothing. */
export function held(s: VarState, place: Place): string | null {
  if (place === 'default') return 'dev'
  if (place === 'target') return s.target === 'dev' ? null : s.target
  return isSet(s, place) ? (PLACES.find((p) => p.id === place)?.value ?? null) : null
}

export const winner = (s: VarState): Place =>
  PLACES.find((p) => held(s, p.id) !== null)?.id ?? 'default'

function step(s: VarState, e: VarEvent): Outcome<VarState> | null {
  const again = (more: Partial<VarState>, note: string) => ({
    state: { ...s, ...more, looked: 0, value: null },
    note,
  })
  if (e.type === 'target')
    return e.target === s.target
      ? null
      : again({ target: e.target }, `The deploy now uses -t ${e.target}.`)
  if (e.type === 'set') {
    const on = !isSet(s, e.place)
    const name = PLACES.find((p) => p.id === e.place)?.name ?? ''
    return again(
      e.place === 'file'
        ? { files: on ? [...s.files, s.target] : s.files.filter((t) => t !== s.target) }
        : { set: { ...s.set, [e.place]: on } },
      `${name}${e.place === 'file' ? ` for ${s.target}` : ''}: ${on ? 'now set' : 'removed'}. The next deploy looks again from the top.`,
    )
  }
  if (s.value !== null) return null
  const place = PLACES[s.looked]
  if (!place) return null
  const value = held(s, place.id)
  return {
    state: { ...s, looked: s.looked + 1, value },
    note:
      value === null
        ? `${place.name}: nothing for catalog here. Look at the next place.`
        : `${place.name}: ${value}. The search stops, and catalog is ${value} in every \${var.catalog}.`,
  }
}

const RAW: Machine<VarState, VarEvent> = {
  initial: {
    target: 'prod',
    set: { cli: false, env: true },
    files: [],
    looked: 0,
    value: null,
  },
  intro: 'A deploy needs a value for the variable catalog. Press Forward to search for it.',
  step,
  next: (s) => (s.value === null ? { type: 'look' } : null),
}

export const MACHINE = predictOnce(RAW, {
  place: 'deploy',
  ask: (s) =>
    s.value === null
      ? {
          text: `With these settings, what is catalog in ${s.target}?`,
          options: ['sandbox', 'ci_tmp', 'ana_dev', 'test', 'prod', 'dev'],
          answer: held(s, winner(s)) ?? 'dev',
          why: 'The places are searched from the top, and the first one with a value wins.',
        }
      : null,
  decides: (e, s) => e.type === 'look' && s.looked === PLACES.findIndex((p) => p.id === winner(s)),
})

/** The job after the target's overrides are laid over the shared definition. */
export function merged(s: VarState): { field: string; value: string; from: string }[] {
  const shared = 'shared'
  return [
    { field: 'name', value: 'orders_daily', from: shared },
    { field: 'catalog', value: s.value ?? '${var.catalog}', from: shared },
    ...(s.target === 'prod'
      ? [{ field: 'on_failure', value: 'oncall@example.com', from: 'prod target' }]
      : []),
  ]
}

export function code(s: VarState): string[] {
  return [
    ...(s.set.env ? ['export BUNDLE_VAR_catalog=ci_tmp'] : []),
    `databricks bundle deploy -t ${s.target}${s.set.cli ? ' \\' : ''}`,
    ...(s.set.cli ? ['  --var="catalog=sandbox"'] : []),
  ]
}

export const YAML = [
  'variables:',
  '  catalog:',
  '    default: dev',
  'targets:',
  '  dev: {}',
  '  test:',
  '    variables:',
  '      catalog: test',
  '  prod:',
  '    variables:',
  '      catalog: prod',
  '    resources:',
  '      jobs:',
  '        orders_daily:',
  '          email_notifications:',
  '            on_failure:',
  '            - oncall@example.com',
]
