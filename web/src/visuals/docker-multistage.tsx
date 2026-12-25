import { useMemo, useState } from 'react'

import { ChoiceView, MiniScene } from './docker-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  access,
  BASES,
  BUILD_FILES,
  CADDY_MB,
  cacheMachine,
  finalMb,
  HOST_FILES,
  PACKAGES,
  PATH,
  takes,
  UID,
  type BaseName,
  type CacheEvent,
  type CacheState,
  type Taken,
  type User,
} from './models/docker-image-views'
import {
  buildMachine,
  built,
  code,
  instructions,
  layers,
  leaks,
  linesOf,
  rootFiles,
  sizeMb,
  tools,
  type Base,
  type Login,
  type Settings,
  type StageName,
  type Stages,
} from './models/docker-multistage'
import { PredictOnce } from './predict-once'

const STAGES = [
  { value: 'single', label: 'One stage' },
  { value: 'multi', label: 'Build + runtime stages' },
] as const
const BASE_OPTIONS = [
  { value: 'full', label: 'python:3.12.16' },
  { value: 'slim', label: 'python:3.12.16-slim' },
] as const
const LOGIN = [
  { value: 'copy', label: 'COPY, then rm' },
  { value: 'mount', label: 'Secret mount' },
] as const

export default function DockerMultistage() {
  const [stages, setStages] = useState<Stages>('single')
  const [base, setBase] = useState<Base>('slim')
  const [login, setLogin] = useState<Login>('copy')
  const settings = useMemo(() => ({ stages, base, login }), [stages, base, login])
  return (
    <VisualFrame id="docker-multistage">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice label="Dockerfile" options={STAGES} value={stages} onChange={setStages} />
            <Choice
              label="Base of the image that ships"
              options={BASE_OPTIONS}
              value={base}
              onChange={setBase}
            />
            <Choice label="Login for packages" options={LOGIN} value={login} onChange={setLogin} />
          </div>
          <Build key={`${stages} ${base} ${login}`} settings={settings} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

const mb = (n: number) => (n === 0 ? 'under 1 KB' : `${n} MB`)

function Build({ settings, still }: { settings: Settings; still: boolean }) {
  const machine = useMemo(() => buildMachine(settings), [settings])
  const sim = useSim(machine)
  const { s } = sim.state
  const done = built(settings, s)
  const running = sim.event?.type === 'run'
  const current = instructions(settings)[s.ran - 1]
  const image = layers(settings, s, 'final')
  const leaked = leaks(settings)

  const stage = (name: StageName, title: string, empty: string) => {
    const list = layers(settings, s, name)
    const left = done && name === 'build'
    return (
      <Place
        name={title}
        stack
        empty={empty}
        {...(left
          ? { state: 'stale' as const, word: 'does not ship' }
          : done
            ? { word: `the image, ${mb(sizeMb(list))}` }
            : {})}
      >
        {list.map((l) => {
          const found = s.opened && l.secret && name === 'final'
          const isNew = running && current?.layer?.id === l.id && current.stage === name
          return (
            <Token
              key={l.id}
              id={l.id}
              {...(l.id === 'venv-final' && { from: 'venv' })}
              {...(l.id === 'netrc' && { from: 'login' })}
              {...(found
                ? { state: 'failed' as const, word: 'login found' }
                : isNew
                  ? { state: 'new' as const, word: `new, ${mb(l.mb)}` }
                  : { word: mb(l.mb) })}
            >
              {l.text}
            </Token>
          )
        })}
      </Place>
    )
  }

  return (
    <SimColumns
      side={
        <>
          <CodePanel
            label="Dockerfile"
            lines={code(settings)}
            current={running ? linesOf(settings, s.ran - 1) : []}
          />
          <div className="readouts">
            <Readout value={done ? `${sizeMb(image)} MB` : '–'} label="image size" />
            <Readout value={done ? tools(settings) : '–'} label="tools an intruder finds" />
            <Readout
              value={s.opened ? (leaked ? 'yes' : 'no') : '–'}
              label="login in the image"
              tone={!s.opened ? 'neutral' : leaked ? 'bad' : 'good'}
            />
          </div>
          <p className="viz__note">Example sizes, before compression.</p>
        </>
      }
    >
      <Scene still={still}>
        <Place name="Your machine" stack>
          <Token
            id="login"
            {...(running && current?.mounts
              ? { state: 'active', word: 'mounted for this RUN only' }
              : {})}
          >
            .netrc, the login for the package index
          </Token>
        </Place>
        <p className="viz__stage">Layers, oldest first</p>
        <div className="boxes boxes--3">
          {settings.stages === 'multi' && stage('build', 'Build stage', 'not started')}
          {stage(
            'final',
            settings.stages === 'multi' ? 'Runtime stage' : 'The only stage',
            'not started',
          )}
        </div>
        <Place
          name="What others see in the image"
          stack
          empty="the build is not done, or nobody looked"
        >
          {s.listed && (
            <Token id="list">
              <code className="docker-line">$ docker run --rm learn-api ls -A /root</code>
              {rootFiles(settings).map((f) => (
                <code key={f} className="docker-line">
                  {f}
                </code>
              ))}
            </Token>
          )}
          {s.opened && (
            <Token id="open" {...(leaked && { state: 'failed', word: 'login found' })}>
              <code className="docker-line">$ docker save learn-api -o api.tar</code>
              <code className="docker-line">
                {leaked
                  ? '# unpack each layer: root/.netrc is in one of them'
                  : '# unpack each layer: no .netrc in any of them'}
              </code>
            </Token>
          )}
        </Place>
      </Scene>
      <SimActions
        sim={sim}
        label="Look into the finished image"
        actions={[
          { label: 'List /root in a container', event: { type: 'list' } },
          { label: 'Open every layer', event: { type: 'open' } },
        ]}
      />
      <SimPlayer sim={sim} />
      <PredictOnce sim={sim} />
    </SimColumns>
  )
}

// ---------- Small views for the Learn steps ----------

const TAKEN = [
  { value: 'dist', label: '/app/dist' },
  { value: 'app', label: '/app' },
] as const

/** Learn step 1: the path after --from decides what ships. */
export function DockerStageCopy() {
  const [taken, setTaken] = useState<Taken>('dist')
  const files = takes(taken)
  return (
    <ChoiceView
      id="docker-stage-copy"
      controls={
        <Choice label="COPY --from=build takes" options={TAKEN} value={taken} onChange={setTaken} />
      }
      note={
        taken === 'dist'
          ? 'Only the finished website goes into the last stage. The packages and node were needed to make it, not to serve it.'
          : 'A second stage alone does not make an image small. The path takes the whole folder, and node_modules comes along.'
      }
    >
      <CodePanel
        label="The last stage of a website"
        lines={['FROM caddy:2.11.9-alpine', 'COPY --from=build \\', `  ${PATH[taken]} /srv`]}
        current={[1, 2]}
      />
      <div className="boxes boxes--3">
        <Place name="Build stage, node" stack>
          {BUILD_FILES.map((f) => (
            <Token
              key={f.path}
              id={f.path}
              {...(files.includes(f)
                ? { state: 'active', word: `taken, ${f.mb} MB` }
                : { state: 'stale', word: `left behind, ${f.mb} MB` })}
            >
              {f.path}: {f.what}
            </Token>
          ))}
        </Place>
        <Place name="Last stage" stack word={`${finalMb(taken)} MB`}>
          <Token id="caddy" word={`${CADDY_MB} MB`}>
            caddy, the web server
          </Token>
          {files.map((f) => (
            <Token key={f.path} id={`copy-${f.path}`} from={f.path} word={`${f.mb} MB`}>
              {f.what}
            </Token>
          ))}
        </Place>
      </div>
    </ChoiceView>
  )
}

const BASE_NAMES = [
  { value: 'full', label: 'Full' },
  { value: 'slim', label: 'Slim' },
  { value: 'alpine', label: 'Alpine' },
  { value: 'distroless', label: 'Distroless' },
] as const

/** Learn step 2: what each base brings along. */
export function DockerBaseContents() {
  const [name, setName] = useState<BaseName>('full')
  const b = BASES[name]
  const part = (label: string, value: string | null) => (
    <Token
      id={label}
      rev={value ?? 'none'}
      {...(value ? { word: 'inside' } : { state: 'stale', word: 'not there' })}
    >
      {label}
      {value && `: ${value}`}
    </Token>
  )
  return (
    <ChoiceView
      id="docker-base-contents"
      controls={
        <Choice label="Python image" options={BASE_NAMES} value={name} onChange={setName} />
      }
      note={b.note}
    >
      <Place name="In the image besides Python" stack word={`about ${b.mb} MB`}>
        {part('C library', b.libc)}
        {part('Shell', b.shell)}
        {part('Package manager', b.packages)}
        {part('Build tools', b.build)}
      </Place>
      <CodePanel
        label="Terminal"
        lines={[
          '$ docker exec -it app sh',
          b.shell ? '#' : 'exec: "sh": executable file not found in $PATH',
        ]}
      />
    </ChoiceView>
  )
}

const USERS = [
  { value: 'root', label: 'No USER line' },
  { value: 'app', label: 'USER 10001' },
] as const

/** Learn step 3: the host checks a number, and 0 passes every check. */
export function DockerUidMount() {
  const [user, setUser] = useState<User>('root')
  return (
    <ChoiceView
      id="docker-uid-mount"
      controls={<Choice label="Dockerfile" options={USERS} value={user} onChange={setUser} />}
      note={
        user === 'root'
          ? 'Without a USER line the process is number 0, the same number as root on the host. Through the mounted folder it can read and change files that belong to root.'
          : 'Number 10001 owns nothing in this folder, so it gets only what the files allow to everybody. A bug in the app now does much less harm.'
      }
    >
      <div className="boxes boxes--3">
        <Place name="Process in the container" kind="process">
          <Token id="uid" rev={user}>
            user number <strong>{UID[user]}</strong>
          </Token>
        </Place>
        <Place name="Mounted from the host: /srv/mail" kind="store" stack>
          {HOST_FILES.map((f) => {
            const can = access(user, f.mode)
            return (
              <Token
                key={f.name}
                id={f.name}
                rev={can}
                {...(user === 'root' ? { state: 'failed' as const, word: can } : { word: can })}
              >
                <strong>{f.name}</strong>
                <br />
                {f.mode}, owner 0
              </Token>
            )
          })}
        </Place>
      </div>
    </ChoiceView>
  )
}

const CACHE = [
  { value: 'mount', label: 'With a cache mount' },
  { value: 'none', label: 'Plain RUN' },
] as const

/** Learn step 4: a cache mount lives on the builder, not in the layer. */
export function DockerCacheMount() {
  const [cache, setCache] = useState<'mount' | 'none'>('mount')
  const mount = cache === 'mount'
  const machine = useMemo(() => cacheMachine(mount), [mount])
  return (
    <VisualFrame id="docker-cache-mount">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice label="RUN uv sync" options={CACHE} value={cache} onChange={setCache} />
          </div>
          <MiniScene<CacheState, CacheEvent>
            key={cache}
            machine={machine}
            still={reducedMotion}
            actions={(s) => [
              {
                label: s.builds === 0 ? 'Build' : 'Change one package, build',
                event: { type: 'build' },
              },
            ]}
          >
            {(s) => (
              <div className="boxes boxes--3">
                <Place name="Package index" empty="nothing downloaded yet">
                  {s.builds > 0 && (
                    <Token
                      id="download"
                      rev={s.builds}
                      {...(s.downloaded === 1
                        ? { state: 'active' as const, word: 'the changed one' }
                        : {})}
                    >
                      sent {s.downloaded} {s.downloaded === 1 ? 'package' : 'packages'}
                    </Token>
                  )}
                </Place>
                <Place
                  name="Cache of the builder"
                  kind="store"
                  empty={mount ? 'empty' : 'not used'}
                >
                  {mount && s.builds > 0 && (
                    <Token
                      id="cache"
                      rev={s.builds}
                      from="download"
                      word="stays for the next build"
                    >
                      {PACKAGES + s.builds - 1} downloads
                    </Token>
                  )}
                </Place>
                <Place name="Layer in the image" stack empty="not built yet">
                  {s.builds > 0 && (
                    <Token id="venv" rev={s.builds} from={mount ? 'cache' : 'download'}>
                      {PACKAGES} installed packages
                    </Token>
                  )}
                  {s.builds > 0 && !mount && (
                    <Token id="extra" rev={s.builds} state="failed" word="not needed">
                      {PACKAGES} downloads
                    </Token>
                  )}
                </Place>
              </div>
            )}
          </MiniScene>
        </>
      )}
    </VisualFrame>
  )
}
