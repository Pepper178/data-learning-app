// A build, instruction by instruction: which layer goes to which stage, and what is in the
// image that ships. Facts:
// - Only the last stage becomes the image; COPY --from takes the named path and nothing else.
//   https://docs.docker.com/build/building/multi-stage/
// - A file deleted in a later layer is only hidden there; the earlier layer still has it.
//   https://docs.docker.com/engine/storage/drivers/#images-and-layers
// - A secret mount exists during one RUN and is not saved in a layer.
//   https://docs.docker.com/build/building/secrets/
// - Layers of a build stage stay in the build cache of the builder:
//   https://docs.docker.com/build/cache/backends/#cache-mode
// - uv reads logins for a private package index from ~/.netrc:
//   https://docs.astral.sh/uv/concepts/authentication/http/
// Sizes are rough, uncompressed example values.
import type { Machine } from '../kit/sim'
import { predictOnce, type Asked, type PredictEvent } from './predict-once'

export type Stages = 'single' | 'multi'
export type Base = 'full' | 'slim'
export type Login = 'copy' | 'mount'
export interface Settings {
  stages: Stages
  base: Base
  login: Login
}

export type StageName = 'build' | 'final'
export interface Layer {
  id: string
  text: string
  mb: number
  /** The file with the package login is readable in this layer. */
  secret?: boolean
}
export interface Instruction {
  code: readonly string[]
  stage: StageName
  /** Instructions such as CMD change the config of the image and add no layer. */
  layer?: Layer
  note: string
  mounts?: boolean
}

const BASE_MB: Record<Base, number> = { full: 1020, slim: 125 }
const VENV_MB = 95
const tag = (b: Base) => `python:3.12.16${b === 'slim' ? '-slim' : ''}`

export function instructions(s: Settings): Instruction[] {
  const multi = s.stages === 'multi'
  const first: StageName = multi ? 'build' : 'final'
  const sync = ['  uv sync --frozen --no-dev \\', '  --no-editable']
  const install: Layer = {
    id: 'venv',
    text: '/app/.venv and the cache of uv',
    mb: VENV_MB + 5,
  }
  const copied = s.login === 'copy'
  return [
    {
      code: [`FROM ${tag(multi ? 'full' : s.base)}${multi ? ' AS build' : ''}`],
      stage: first,
      layer: {
        id: `base-${first}`,
        text: tag(multi ? 'full' : s.base),
        mb: BASE_MB[multi ? 'full' : s.base],
      },
      note: multi
        ? 'The build stage starts from the full image, with compilers and git. It will not ship, so its size does not matter.'
        : 'There is one stage, so every layer from here on is part of the image that ships.',
    },
    {
      code: ['RUN pip install uv==0.13.8'],
      stage: first,
      layer: { id: 'uv', text: 'uv, the package tool', mb: 40 },
      note: 'uv is needed to install packages. The running app never uses it.',
    },
    {
      code: ['WORKDIR /app', 'COPY pyproject.toml uv.lock ./', 'COPY src ./src'],
      stage: first,
      layer: { id: 'src', text: 'lockfile and source code', mb: 1 },
      note: 'The list of packages and the source code go in.',
    },
    ...(copied
      ? [
          {
            code: ['COPY .netrc /root/.netrc'],
            stage: first,
            layer: { id: 'netrc', text: '/root/.netrc, the login', mb: 0, secret: true },
            note: 'The private package index asks for a login, so the file with it is copied in. It is now in a layer of its own.',
          },
        ]
      : []),
    {
      code: copied
        ? ['RUN uv sync --frozen --no-dev \\', '  --no-editable']
        : ['RUN --mount=type=secret,id=netrc,\\', 'target=/root/.netrc \\', ...sync],
      stage: first,
      layer: install,
      mounts: !copied,
      note: copied
        ? 'uv logs in, installs 60 packages and the app into /app/.venv.'
        : 'BuildKit shows the login file to this one RUN as a mount. uv installs into /app/.venv. When the RUN ends, the mount is gone, and the layer holds only what was written.',
    },
    ...(copied
      ? [
          {
            code: ['RUN rm /root/.netrc'],
            stage: first,
            layer: { id: 'rm', text: 'a mark: .netrc is deleted', mb: 0 },
            note: 'rm cannot change an earlier layer. It adds a new layer with a mark that hides the file.',
          },
        ]
      : []),
    ...(multi
      ? [
          {
            code: [`FROM ${tag(s.base)}`],
            stage: 'final' as const,
            layer: { id: 'base-final', text: tag(s.base), mb: BASE_MB[s.base] },
            note: 'A second FROM starts again from a clean base. Nothing from the build stage is here.',
          },
          {
            code: ['COPY --from=build \\', '  /app/.venv /app/.venv'],
            stage: 'final' as const,
            layer: { id: 'venv-final', text: '/app/.venv', mb: VENV_MB },
            note: `COPY --from takes exactly the path you name. uv, its cache${copied ? ', the login' : ''} and the source code are not under /app/.venv, so they stay behind.`,
          },
        ]
      : []),
    {
      code: ['ENV PATH=/app/.venv/bin:$PATH', 'CMD ["uvicorn", "api.main:app"]'],
      stage: 'final',
      note: 'ENV and CMD only change the config of the image: no layer. The build is done, and the last stage is the image.',
    },
  ]
}

export const code = (s: Settings) => instructions(s).flatMap((i) => i.code)
/** The code lines of instruction n. */
export function linesOf(s: Settings, n: number): number[] {
  const all = instructions(s)
  const start = all.slice(0, n).flatMap((i) => i.code).length
  return (all[n]?.code ?? []).map((_, i) => start + i)
}

export interface State {
  /** Instructions that have run. */
  ran: number
  /** Ways in which somebody looked at the finished image. */
  listed: boolean
  opened: boolean
}
export type Event = { type: 'run' } | { type: 'list' } | { type: 'open' }

export const built = (settings: Settings, s: State) => s.ran === instructions(settings).length
export const layers = (settings: Settings, s: State, stage: StageName): Layer[] =>
  instructions(settings)
    .slice(0, s.ran)
    .flatMap((i) => (i.stage === stage && i.layer ? [i.layer] : []))
export const sizeMb = (of: readonly Layer[]) => of.reduce((mb, l) => mb + l.mb, 0)
const image = (settings: Settings) =>
  layers(settings, { ran: Infinity, listed: false, opened: false }, 'final')
export const leaks = (settings: Settings) => image(settings).some((l) => l.secret)

/** `ls -A /root`: pip and uv keep their caches there, in the stage in which they ran. */
export const rootFiles = (settings: Settings) =>
  settings.stages === 'single' ? ['.bashrc', '.cache', '.profile'] : ['.bashrc', '.profile']

export function tools(settings: Settings): string {
  const uv = image(settings).some((l) => l.id === 'uv')
  return [
    ...(settings.base === 'full' ? ['gcc', 'git'] : []),
    'apt',
    'pip',
    ...(uv ? ['uv'] : []),
  ].join(', ')
}

export const YES = 'Yes, in one of its layers'
export const NO_STAGE = 'No, it stayed in the build stage'
export const NO_MOUNT = 'No, it was never in any layer'

function openNote(settings: Settings): string {
  if (leaks(settings))
    return 'They unpack the layer of the COPY and read the login. The rm came later and only hid the file. Treat the login as stolen: replace it, then fix the build.'
  if (settings.login === 'copy')
    return 'No layer of this image has the login. It is still in a layer of the build stage, in the cache of the builder, so do not share that cache.'
  return 'No layer has the login: not in the image, and not in the cache of the builder.'
}

export function buildMachine(settings: Settings): Machine<Asked<State>, Event | PredictEvent> {
  const all = instructions(settings)
  const machine: Machine<State, Event> = {
    initial: { ran: 0, listed: false, opened: false },
    intro:
      'The app needs packages from a private index, so the build needs a login. Press Forward to run the Dockerfile and watch which layer goes where.',
    step(s, e) {
      switch (e.type) {
        case 'run': {
          const i = all[s.ran]
          return i ? { state: { ...s, ran: s.ran + 1 }, note: i.note } : null
        }
        case 'list':
          return !built(settings, s) || s.listed
            ? null
            : {
                state: { ...s, listed: true },
                note: leaks(settings)
                  ? 'The container shows the layers as one file system, and the mark on top hides the login. It looks clean. Is it?'
                  : 'No login in the container. The container shows all layers as one file system, so this alone does not prove much.',
              }
        case 'open':
          return !built(settings, s) || s.opened
            ? null
            : { state: { ...s, opened: true }, note: openNote(settings) }
      }
    },
    next: (s) =>
      !built(settings, s)
        ? { type: 'run' }
        : !s.listed
          ? { type: 'list' }
          : s.opened
            ? null
            : { type: 'open' },
  }
  return predictOnce(machine, {
    place: 'image',
    ask: (s) =>
      built(settings, s) && !s.opened
        ? {
            text: 'Somebody pulls the image and opens every layer. Do they find the login?',
            options: [YES, NO_STAGE, NO_MOUNT],
            answer: leaks(settings) ? YES : settings.login === 'copy' ? NO_STAGE : NO_MOUNT,
            why: 'What counts is whether a layer of the last stage ever held the file, not whether you can see it in a container.',
          }
        : null,
    decides: (e) => e.type === 'open',
  })
}
