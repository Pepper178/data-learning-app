// A GitHub Actions job that deploys a bundle: steps run in order and stop at the first failure;
// with workload identity federation the sign-in is a token exchange. Checked against
// https://docs.databricks.com/aws/en/dev-tools/auth/provider-github (id-token: write lets GitHub
// issue an OIDC token; the CLI exchanges it for a Databricks OAuth token; the federation policy
// checks issuer, subject and audience; environment: puts the environment in the subject) and .../dev-tools/cli/bundle-commands (validate, deploy,
// run). The CLI signs in within its first command; the model draws it as steps of its own.
import type { Machine, Outcome } from '../kit/sim'
import { predictOnce } from './predict-once'

export type Event = 'pr' | 'main'
export type Auth = 'oidc' | 'pat'
export type StepId = 'checkout' | 'setup' | 'token' | 'exchange' | 'validate' | 'deploy' | 'run'

export interface CiState {
  event: Event
  auth: Auth
  /** A mistake in databricks.yml. */
  broken: boolean
  /** The job has permissions: id-token: write. */
  idToken: boolean
  /** The workflow runs in the repository that the federation policy trusts. */
  trusted: boolean
  /** The person whose token is stored still works here. */
  owner: boolean
  done: number
  failed: boolean
}

export type CiEvent =
  | { type: 'event' }
  | { type: 'auth' }
  | { type: 'break' }
  | { type: 'permission' }
  | { type: 'fork' }
  | { type: 'leave' }
  | { type: 'step' }

export const LABEL: Record<StepId, string> = {
  checkout: 'checkout',
  setup: 'setup-cli',
  token: 'GitHub OIDC token',
  exchange: 'token exchange',
  validate: 'bundle validate',
  deploy: 'bundle deploy',
  run: 'bundle run',
}

export const steps = (s: CiState): StepId[] => [
  'checkout',
  'setup',
  ...(s.auth === 'oidc' ? (['token', 'exchange'] as const) : []),
  'validate',
  'deploy',
  ...(s.event === 'pr' ? (['run'] as const) : []),
]

export const target = (s: CiState) => (s.event === 'pr' ? 'dev' : 'prod')

/** The step where this run stops, or null when every step passes. */
export function stopsAt(s: CiState): StepId | null {
  if (s.auth === 'oidc' && !s.idToken) return 'token'
  if (s.auth === 'oidc' && !s.trusted) return 'exchange'
  if (s.auth === 'pat' && !s.owner) return 'validate'
  return s.broken ? 'validate' : null
}

function note(s: CiState, id: StepId): string {
  if (stopsAt(s) === id) {
    if (id === 'token')
      return 'The job may not request an OIDC token: id-token: write is missing. The run stops.'
    if (id === 'exchange')
      return 'Databricks checks the token against the federation policy. The subject is another repository, so it gives nothing back.'
    if (s.auth === 'pat' && !s.owner)
      return "validate cannot sign in: the stored token stopped working with its owner's account."
    return 'validate finds the mistake in databricks.yml and fails.'
  }
  switch (id) {
    case 'checkout':
      return 'The runner gets the code of this commit.'
    case 'setup':
      return 'The Databricks CLI is installed on the runner.'
    case 'token':
      return 'GitHub issues a short-lived token that says which repository and environment this job is.'
    case 'exchange':
      return "The token matches the service principal's federation policy. Databricks returns an OAuth token for that principal."
    case 'validate':
      return `The configuration is valid for ${target(s)}. Nothing has changed yet.`
    case 'deploy':
      return `deploy creates or updates the resources in ${target(s)}. It runs no job.`
    case 'run':
      return 'bundle run starts the job in dev as a test.'
  }
}

function step(s: CiState, e: CiEvent): Outcome<CiState> | null {
  const again = (more: Partial<CiState>, text: string) => ({
    state: { ...s, ...more, done: 0, failed: false },
    note: text,
  })
  switch (e.type) {
    case 'event':
      return again(
        { event: s.event === 'pr' ? 'main' : 'pr' },
        s.event === 'pr' ? 'Now a merge to main.' : 'Now a pull request.',
      )
    case 'auth':
      return again(
        { auth: s.auth === 'oidc' ? 'pat' : 'oidc' },
        s.auth === 'oidc'
          ? "The workflow now reads a person's access token from CI secrets."
          : 'The workflow now uses federation and stores no Databricks secret.',
      )
    case 'break':
      return again(
        { broken: !s.broken },
        s.broken ? 'databricks.yml is fixed.' : 'A commit adds a mistake to databricks.yml.',
      )
    case 'permission':
      return again(
        { idToken: !s.idToken },
        s.idToken ? 'id-token: write is removed.' : 'id-token: write is back.',
      )
    case 'fork':
      return again(
        { trusted: !s.trusted },
        s.trusted
          ? 'Someone runs this workflow in a fork, a copy of the repository under another name.'
          : 'It runs in the trusted repository.',
      )
    case 'leave':
      return again(
        { owner: !s.owner },
        s.owner ? 'The token owner leaves the company.' : 'The token owner is back.',
      )
    case 'step': {
      const id = steps(s)[s.done]
      if (s.failed || !id) return null
      return {
        state: { ...s, done: s.done + 1, failed: stopsAt(s) === id },
        note: note(s, id),
      }
    }
  }
}

const RAW: Machine<CiState, CiEvent> = {
  initial: {
    event: 'pr',
    auth: 'oidc',
    broken: false,
    idToken: true,
    trusted: true,
    owner: true,
    done: 0,
    failed: false,
  },
  intro: 'A pull request starts the workflow. Press Forward to run it one step at a time.',
  step,
  next: (s) => (!s.failed && s.done < steps(s).length ? { type: 'step' } : null),
}

const OPTIONS: Partial<Record<StepId, string>> = {
  token: 'Stops at the OIDC token',
  exchange: 'Stops at the exchange',
  validate: 'Stops at validate',
}
const END = 'Runs to the end'

export const MACHINE = predictOnce(RAW, {
  place: 'workspace',
  ask: (s) =>
    !s.failed && s.done < steps(s).length
      ? {
          text: 'With these settings, how far does this run get?',
          options: [END, ...Object.values(OPTIONS)],
          answer: OPTIONS[stopsAt(s) ?? 'run'] ?? END,
          why: 'Each step needs the one before. The first failure ends the run.',
        }
      : null,
  decides: (e, s) =>
    e.type === 'step' && (s.done === steps(s).length - 1 || steps(s)[s.done] === stopsAt(s)),
})

export function code(s: CiState): { lines: string[]; current: number } {
  const lines = [
    ...(s.auth === 'oidc'
      ? [
          'permissions:',
          ...(s.idToken ? ['  id-token: write'] : []),
          '  contents: read',
          `environment: ${target(s)}`,
          'env:',
          '  DATABRICKS_AUTH_TYPE:',
          '    github-oidc',
          '  DATABRICKS_CLIENT_ID:',
          '    ${{ vars.SP_CLIENT_ID }}',
        ]
      : ['env:', '  DATABRICKS_TOKEN:', '    ${{ secrets.LAN_PAT }}']),
    '  DATABRICKS_HOST:',
    '    ${{ vars.DATABRICKS_HOST }}',
    'steps:',
    '- uses: actions/checkout@v4',
    '- uses: databricks/setup-cli@main',
    '- run: databricks bundle validate',
    `    -t ${target(s)}`,
    '- run: databricks bundle deploy',
    `    -t ${target(s)}`,
    ...(s.event === 'pr'
      ? ['- run: databricks bundle run', `    -t ${target(s)} orders_daily`]
      : []),
  ]
  const id = steps(s)[s.done - 1]
  const mark: Partial<Record<StepId, string>> = {
    checkout: '- uses: actions',
    setup: '- uses: databricks',
    token: '  DATABRICKS_AUTH',
    exchange: '  DATABRICKS_CLIENT',
    validate: '- run: databricks bundle validate',
    deploy: '- run: databricks bundle deploy',
    run: '- run: databricks bundle run',
  }
  const start = id ? mark[id] : undefined
  return { lines, current: start ? lines.findIndex((l) => l.startsWith(start)) : -1 }
}
