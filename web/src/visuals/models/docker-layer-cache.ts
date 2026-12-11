// Rebuilding the API image after one change. Two Dockerfiles: dependencies installed before
// the code is copied, or everything copied at once. Example times in seconds.
export type Order = 'deps-first' | 'copy-all'
export type Change = 'code' | 'lockfile' | 'readme' | 'base'

export interface Settings {
  order: Order
  change: Change
}

export interface BuildStep {
  /** Line of the code panel. */
  line: number
  text: string
  cached: boolean
  seconds: number
}

export interface BuildResult {
  steps: BuildStep[]
  seconds: number
  /** First step that missed the cache, or null when everything was cached. */
  firstMiss: string | null
}

const BASE = 'FROM python:3.12.16-slim'
const UV = 'COPY --from=ghcr.io/astral-sh/uv:0.13.8 /uv /bin/uv'
const CMD = 'CMD ["uvicorn", "api.main:app", "--host", "0.0.0.0"]'

export function code(s: Settings): string[] {
  const base = s.change === 'base' ? 'FROM python:3.12.17-slim' : BASE
  return s.order === 'deps-first'
    ? [
        base,
        UV,
        'WORKDIR /app',
        'COPY pyproject.toml uv.lock ./',
        'RUN uv sync --frozen --no-dev --no-install-project',
        'COPY README.md ./',
        'COPY src ./src',
        'RUN uv sync --frozen --no-dev',
        CMD,
      ]
    : [base, UV, 'WORKDIR /app', 'COPY . .', 'RUN uv sync --frozen --no-dev', CMD]
}

interface Instr {
  line: number
  text: string
  /** Which changes make this step's input differ. */
  sees: Change[]
  seconds: number
}

const DEPS_FIRST: Instr[] = [
  { line: 0, text: 'FROM: base image', sees: ['base'], seconds: 8 },
  { line: 1, text: 'COPY uv binary', sees: [], seconds: 1 },
  { line: 2, text: 'WORKDIR /app', sees: [], seconds: 0 },
  { line: 3, text: 'COPY pyproject.toml uv.lock', sees: ['lockfile'], seconds: 0.1 },
  { line: 4, text: 'RUN uv sync: 60 packages', sees: [], seconds: 45 },
  {
    line: 5,
    text: 'COPY README.md (the package metadata reads it)',
    sees: ['readme'],
    seconds: 0.1,
  },
  { line: 6, text: 'COPY src', sees: ['code'], seconds: 0.2 },
  { line: 7, text: 'RUN uv sync: install the app', sees: [], seconds: 2 },
  { line: 8, text: 'CMD: image config only', sees: [], seconds: 0 },
]

const COPY_ALL: Instr[] = [
  { line: 0, text: 'FROM: base image', sees: ['base'], seconds: 8 },
  { line: 1, text: 'COPY uv binary', sees: [], seconds: 1 },
  { line: 2, text: 'WORKDIR /app', sees: [], seconds: 0 },
  {
    line: 3,
    text: 'COPY . . (whole build context)',
    sees: ['code', 'lockfile', 'readme'],
    seconds: 0.3,
  },
  { line: 4, text: 'RUN uv sync: 60 packages and the app', sees: [], seconds: 47 },
  { line: 5, text: 'CMD: image config only', sees: [], seconds: 0 },
]

export function build(s: Settings): BuildResult {
  const plan = s.order === 'deps-first' ? DEPS_FIRST : COPY_ALL
  let missed = false
  let firstMiss: string | null = null
  const steps = plan.map((i) => {
    // Once one step misses the cache, every later step runs again.
    if (!missed && i.sees.includes(s.change)) {
      missed = true
      firstMiss = i.text
    }
    return { line: i.line, text: i.text, cached: !missed, seconds: missed ? i.seconds : 0 }
  })
  const seconds = Math.round(steps.reduce((t, st) => t + st.seconds, 0) * 10) / 10
  return { steps, seconds, firstMiss }
}
