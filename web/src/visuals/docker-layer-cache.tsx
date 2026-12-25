import { useMemo, useState } from 'react'

import { ChoiceView, MachineView, MiniScene } from './docker-parts'
import { CodePanel } from './kit/CodePanel'
import { CheckList, Choice, Readout } from './kit/controls'
import { Place, Token } from './kit/Scene'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import {
  buildSeconds,
  cacheKeys,
  contextMb,
  DIGEST,
  diskMb,
  FOLDER,
  goBuild,
  imageLine,
  isSent,
  LOOK,
  PATTERNS,
  STORE,
  stored,
  tagMachine,
  type GoChange,
  type ImageName,
  type KeyChange,
  type LookEvent,
  type LookState,
  type Pattern,
  type Ref,
  type StoreEvent,
  type StoreState,
  type TagEvent,
  type TagState,
} from './models/docker-layer-views'

import { build, code, type Change, type Order } from './models/docker-layer-cache'

const ORDERS = [
  { value: 'deps-first', label: 'Dependencies first' },
  { value: 'copy-all', label: 'Copy everything first' },
] as const
const CHANGES = [
  { value: 'code', label: 'A line of code' },
  { value: 'lockfile', label: 'uv.lock' },
  { value: 'readme', label: 'README.md' },
  { value: 'base', label: 'Base image tag' },
] as const

export default function DockerLayerCache() {
  const [order, setOrder] = useState<Order>('copy-all')
  const [change, setChange] = useState<Change>('code')
  const [step, setStep] = useState(0)
  const settings = { order, change }
  const r = build(settings)
  const at = Math.min(step, r.steps.length - 1)
  const done = at === r.steps.length - 1
  const current = r.steps[at]
  const reset = () => setStep(0)

  return (
    <VisualFrame id="docker-layer-cache">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Dockerfile"
              options={ORDERS}
              value={order}
              onChange={(v) => {
                setOrder(v)
                reset()
              }}
            />
            <Choice
              label="Since the last build you changed"
              options={CHANGES}
              value={change}
              onChange={(v) => {
                setChange(v)
                reset()
              }}
            />
          </div>
          <StepPlayer
            captions={r.steps.map(
              (s) => `${s.text}: ${s.cached ? 'CACHED' : `runs again, ${s.seconds} s`}`,
            )}
            step={at}
            onStep={setStep}
          />
          <ol className="box__chips" aria-label="Build steps so far">
            {r.steps.slice(0, at + 1).map((s) => (
              <li key={s.line} className={`chip chip--wrap ${s.cached ? 'cat-1' : 'cat-4'}`}>
                {s.cached ? 'CACHED' : 'RUN'} {s.text}
              </li>
            ))}
          </ol>
          <CodePanel label="Dockerfile" lines={code(settings)} current={current?.line ?? 0} />
          <div className="readouts">
            <Readout
              value={done ? `${r.seconds} s` : '…'}
              label="rebuild time"
              tone={done ? (r.seconds > 10 ? 'bad' : 'good') : 'neutral'}
            />
            <Readout
              value={done ? (r.firstMiss ?? 'none, all cached') : '…'}
              label="first cache miss"
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

/** Learn step 1: a layer that is already here is not downloaded again. */
export function DockerSharedLayers() {
  const toggle = (s: StoreState, image: ImageName) => {
    const type = s.images.includes(image) ? 'remove' : 'pull'
    return {
      label: `docker ${type === 'pull' ? 'pull' : 'rmi'} ${image}`,
      event: { type, image },
    } as const
  }
  return (
    <MachineView<StoreState, StoreEvent>
      id="docker-shared-layers"
      machine={STORE}
      actions={(s) => [toggle(s, 'learn-api'), toggle(s, 'learn-worker')]}
    >
      {(s) => (
        <Place
          name="Layers on this host"
          kind="store"
          stack
          empty="no image yet"
          word={`${diskMb(s)} MB`}
        >
          {stored(s).map((l) => (
            <Token key={l.id} id={l.id} word={`${l.mb} MB`}>
              {l.id} <strong>{l.what}</strong>
              <br />
              used by {l.users.join(' and ')}
            </Token>
          ))}
        </Place>
      )}
    </MachineView>
  )
}

const REFS = [
  { value: 'tag', label: 'A tag' },
  { value: 'digest', label: 'A digest' },
] as const

/** Learn step 2: one line of configuration, two servers, maybe two images. */
export function DockerTagMoves() {
  const [ref, setRef] = useState<Ref>('tag')
  const machine = useMemo(() => tagMachine(ref), [ref])
  return (
    <VisualFrame id="docker-tag-moves">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice label="Both servers use" options={REFS} value={ref} onChange={setRef} />
          </div>
          <CodePanel label="compose.yaml on vm-1 and vm-2" lines={[imageLine(ref)]} />
          <MiniScene<TagState, TagEvent>
            key={ref}
            machine={machine}
            still={reducedMotion}
            actions={() => [
              { label: 'Deploy to vm-1', event: { type: 'vm1' } },
              { label: 'Push billing:1.4 again', event: { type: 'push' } },
              { label: 'Deploy to vm-2', event: { type: 'vm2' } },
            ]}
          >
            {(s) => {
              const differ = s.vm1 !== null && s.vm2 !== null && s.vm1 !== s.vm2
              const server = (id: 'vm1' | 'vm2', name: string) => (
                <Place name={name} kind="process" empty="nothing deployed">
                  {s[id] && (
                    <Token
                      id={id}
                      rev={s[id]}
                      from={`image-${s[id]}`}
                      {...(differ && { state: 'failed', word: 'not the same' })}
                    >
                      runs {DIGEST[s[id]]}
                    </Token>
                  )}
                </Place>
              )
              return (
                <div className="boxes boxes--3">
                  <Place name="Registry" kind="store" stack>
                    <Token id="image-first" {...(s.tag === 'first' && { word: 'tag 1.4' })}>
                      {DIGEST.first}
                    </Token>
                    {s.tag === 'second' && (
                      <Token id="image-second" state="new" word="tag 1.4">
                        {DIGEST.second}
                      </Token>
                    )}
                  </Place>
                  {server('vm1', 'vm-1')}
                  {server('vm2', 'vm-2')}
                </div>
              )
            }}
          </MiniScene>
        </>
      )}
    </VisualFrame>
  )
}

const KEY_CHANGES = [
  { value: 'touch', label: 'Save app.py unchanged' },
  { value: 'edit', label: 'Change a line in app.py' },
  { value: 'run', label: 'Change the RUN line' },
] as const
const KEY_NOTE: Record<KeyChange, string> = {
  touch:
    'Only the time of the file changed, and the time is not compared. Both steps come from the cache.',
  edit: 'The checksum is another one, so COPY runs again. The text of RUN is the same, but a step after a miss always runs.',
  run: 'The files are the same, so COPY comes from the cache. The command text is another one, so RUN runs.',
}

/** Learn step 3: a checksum for COPY, the text for RUN. */
export function DockerCacheKey() {
  const [change, setChange] = useState<KeyChange>('touch')
  const k = cacheKeys(change)
  const state = (hit: boolean) =>
    hit ? { word: 'CACHED' } : ({ state: 'active', word: 'runs again' } as const)
  return (
    <ChoiceView
      id="docker-cache-key"
      controls={
        <Choice
          label="Since the last build"
          options={KEY_CHANGES}
          value={change}
          onChange={setChange}
        />
      }
      note={KEY_NOTE[change]}
    >
      <Place name="The builder compares" stack>
        <Token id="copy" rev={change} {...state(k.copy.hit)}>
          <strong>COPY src ./src</strong>
          <br />
          checksum {k.copy.before} → {k.copy.now}
          <br />
          (saved {k.time.before} → {k.time.now}, not compared)
        </Token>
        <Token id="run" rev={change} {...state(k.run.hit)}>
          <strong>RUN {k.run.text}</strong>
          <br />
          {k.run.same ? 'the same text' : 'another text'}
        </Token>
      </Place>
    </ChoiceView>
  )
}

const GO_CHANGES = [
  { value: 'code', label: 'main.go' },
  { value: 'module', label: 'go.mod: a new module' },
  { value: 'nothing', label: 'Nothing' },
] as const
const GO_NOTE: Record<GoChange, string> = {
  code: 'Step 4 is the first one without CACHED. The download of the modules is above it, so it is not repeated.',
  module:
    'A new module changes go.mod, the first file that is copied. Everything below runs again, and now it should.',
  nothing: 'Every step is CACHED. The build is done in less than a second.',
}

/** Learn step 4: find the first line that is not CACHED. */
export function DockerBuildOutput() {
  const [change, setChange] = useState<GoChange>('code')
  return (
    <ChoiceView
      id="docker-build-output"
      controls={
        <Choice
          label="Changed in a Go project"
          options={GO_CHANGES}
          value={change}
          onChange={setChange}
        />
      }
      note={GO_NOTE[change]}
    >
      <Place name="Output of docker build" stack word={`${buildSeconds(change)} s`}>
        {goBuild(change).map((s) => (
          <Token
            key={s.text}
            id={s.text}
            rev={String(s.cached)}
            {...(s.cached ? { word: 'CACHED' } : { state: 'active', word: `${s.seconds} s` })}
          >
            <code>{s.text}</code>
          </Token>
        ))}
      </Place>
    </ChoiceView>
  )
}

/** Learn step 5: every pattern takes something out of the context. */
export function DockerBuildContext() {
  const [ignored, setIgnored] = useState<Set<Pattern>>(new Set(['.git']))
  const total = contextMb(ignored)
  return (
    <ChoiceView
      id="docker-build-context"
      controls={
        <CheckList
          label=".dockerignore has"
          options={PATTERNS}
          value={ignored}
          onChange={setIgnored}
        />
      }
      note={
        ignored.size === PATTERNS.length
          ? `Only what the image needs is left: ${total} MB. A new test file does not touch the cache any more.`
          : `COPY . . takes everything that is not ignored: ${total} MB go to the builder and into a layer.`
      }
    >
      <Place name="Folder of the project" stack word={`${total} MB sent`}>
        {FOLDER.map((f) => {
          const sent = isSent(f, ignored)
          return (
            <Token
              key={f.path}
              id={f.path}
              rev={String(sent)}
              {...(sent
                ? { state: 'active' as const, word: `sent, ${f.mb} MB` }
                : { state: 'stale' as const, word: 'ignored' })}
            >
              {f.path}
            </Token>
          )
        })}
      </Place>
    </ChoiceView>
  )
}

/** Learn step 6: gone in the container, still there in the image. */
export function DockerDeletedFile() {
  return (
    <MachineView<LookState, LookEvent>
      id="docker-deleted-file"
      machine={LOOK}
      label="Look for the key"
      actions={() => [
        { label: 'List the folder in a container', event: { type: 'list' } },
        { label: 'Unpack each layer', event: { type: 'unpack' } },
      ]}
    >
      {(s) => (
        <>
          <Place name="Layers of the image, newest first" kind="store" stack>
            <Token id="rm">RUN git clone … && rm: the code, and a mark on id_deploy</Token>
            <Token id="key" {...(s.unpacked && { state: 'failed', word: 'key found' })}>
              COPY id_deploy: the key
            </Token>
            <Token id="base">FROM: the base image</Token>
          </Place>
          <Place name="What you find" stack empty="not looked yet">
            {s.listed && (
              <Token id="listed" word="no key">
                <code className="docker-line">$ docker run --rm app ls /root/.ssh</code>
                <code className="docker-line">(empty)</code>
              </Token>
            )}
            {s.unpacked && (
              <Token id="unpacked" state="failed" word="key found">
                <code className="docker-line">$ docker save app | tar x</code>
                <code className="docker-line"># then each layer: root/.ssh/id_deploy</code>
              </Token>
            )}
          </Place>
        </>
      )}
    </MachineView>
  )
}
