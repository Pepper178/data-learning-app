// What ships in the API image: one stage or two, a full or slim runtime base, root or not.
// Sizes are rough, uncompressed and for illustration.
export type Stages = 'single' | 'multi'
export type Base = 'full' | 'slim'

export interface Settings {
  stages: Stages
  base: Base
  nonRoot: boolean
}

export interface ShipStep {
  line: number
  text: string
}

export interface ShipResult {
  steps: ShipStep[]
  sizeMb: number
  /** Tools an attacker would find in the running image. */
  tools: string[]
  user: string
}

const UV = 'COPY --from=ghcr.io/astral-sh/uv:0.13.8 /uv /bin/uv'
const CMD = 'CMD ["uvicorn", "api.main:app", "--host", "0.0.0.0"]'
const BASE_MB: Record<Base, number> = { full: 1020, slim: 125 }
const VENV_MB = 95
const UV_MB = 40

function tag(b: Base) {
  return b === 'full' ? 'python:3.12.16' : 'python:3.12.16-slim'
}

export function code(s: Settings): string[] {
  const build = [
    'WORKDIR /app',
    'COPY pyproject.toml uv.lock ./',
    'RUN uv sync --frozen --no-dev --no-install-project',
    'COPY src ./src',
    'RUN uv sync --frozen --no-dev --no-editable',
  ]
  if (s.stages === 'single') {
    return [
      `FROM ${tag(s.base)}`,
      UV,
      ...build,
      'ENV PATH=/app/.venv/bin:$PATH',
      ...(s.nonRoot ? ['USER 10001'] : []),
      CMD,
    ]
  }
  return [
    'FROM python:3.12.16 AS build',
    UV,
    ...build,
    '',
    `FROM ${tag(s.base)}`,
    ...(s.nonRoot ? ['RUN useradd --system --uid 10001 --no-create-home api'] : []),
    'COPY --from=build /app/.venv /app/.venv',
    'ENV PATH=/app/.venv/bin:$PATH',
    ...(s.nonRoot ? ['USER 10001'] : []),
    CMD,
  ]
}

export function ship(s: Settings): ShipResult {
  const lines = code(s)
  const at = (prefix: string, from = 0) => {
    const i = lines.findIndex((l, n) => n >= from && l.startsWith(prefix))
    return i < 0 ? 0 : i
  }
  const fullTools = ['gcc', 'make', 'git', 'curl', 'apt', 'pip', 'a shell']
  const slimTools = ['apt', 'pip', 'a shell']
  const runtimeTools = s.base === 'full' ? fullTools : slimTools
  const user = s.nonRoot ? 'uid 10001 (api)' : 'root (uid 0)'
  if (s.stages === 'single') {
    return {
      steps: [
        { line: 0, text: `The image starts from ${tag(s.base)} (about ${BASE_MB[s.base]} MB)` },
        { line: 1, text: `The uv binary (about ${UV_MB} MB) stays in the image` },
        {
          line: at('RUN uv sync --frozen --no-dev --no-editable'),
          text: `The virtual environment adds about ${VENV_MB} MB`,
        },
        { line: s.nonRoot ? at('USER') : at('CMD'), text: `The process runs as ${user}` },
      ],
      sizeMb: BASE_MB[s.base] + UV_MB + VENV_MB,
      tools: [...runtimeTools, 'uv'],
      user,
    }
  }
  const runtime = at('FROM', 2)
  return {
    steps: [
      { line: 0, text: 'The build stage can use the full image, with compilers; it never ships' },
      {
        line: at('RUN uv sync --frozen --no-dev --no-editable'),
        text: 'The build stage installs the app into /app/.venv',
      },
      {
        line: runtime,
        text: `The final image starts again from ${tag(s.base)} (about ${BASE_MB[s.base]} MB)`,
      },
      {
        line: at('COPY --from=build'),
        text: `Only the virtual environment is copied over (about ${VENV_MB} MB)`,
      },
      { line: s.nonRoot ? at('USER') : at('CMD'), text: `The process runs as ${user}` },
    ],
    sizeMb: BASE_MB[s.base] + VENV_MB,
    tools: runtimeTools,
    user,
  }
}
