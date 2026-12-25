import { useMemo, useState } from 'react'

import { ChoiceView, MachineView } from './docker-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  code,
  lost,
  STORAGE_LINES,
  storageMachine,
  visible,
  type Files,
  type Storage,
} from './models/docker-storage-lifecycle'
import {
  APP_MB,
  canWrite,
  COPY_UP,
  FILE_MB,
  leftBehind,
  LIMIT_MB,
  memory,
  OWNER,
  PILE,
  SOURCES,
  VOLUME_IDS,
  type CopyEvent,
  type CopyState,
  type OwnerEvent,
  type OwnerState,
  type PileEvent,
  type PileState,
  type Source,
} from './models/docker-storage-views'
import { PredictOnce } from './predict-once'

const STORAGE = [
  { value: 'layer', label: 'Nothing mounted' },
  { value: 'named', label: 'Named volume' },
  { value: 'bind', label: 'Bind mount' },
  { value: 'tmpfs', label: 'tmpfs' },
  { value: 'anonymous', label: 'VOLUME in the image' },
] as const

export default function DockerStorageLifecycle() {
  const [storage, setStorage] = useState<Storage>('layer')
  return (
    <VisualFrame id="docker-storage-lifecycle">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="At /data/uploads there is"
              options={STORAGE}
              value={storage}
              onChange={setStorage}
            />
          </div>
          <Life key={storage} storage={storage} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

const photos = (files: Files, before: Files | null) =>
  files.map((n) => (
    <Token
      key={n}
      id={`photo-${n}`}
      from="app"
      {...(before && !before.includes(n) && { state: 'new' })}
    >
      photo-{n}.jpg
    </Token>
  ))

function Life({ storage, still }: { storage: Storage; still: boolean }) {
  const machine = useMemo(() => storageMachine(storage), [storage])
  const sim = useSim(machine)
  const { s } = sim.state
  const c = s.container
  const seen = visible(storage, s)
  const uploaded = sim.event?.type === 'upload' ? [s.sent] : []
  // Only the upload of this step is new; files that were there before are not.
  const old = Array.from({ length: s.sent }, (_, i) => i + 1).filter((n) => !uploaded.includes(n))

  return (
    <SimColumns
      side={
        <>
          <CodePanel label="compose.yaml" lines={code(storage)} current={STORAGE_LINES[storage]} />
          <div className="readouts">
            <Readout value={c ? String(seen.length) : '–'} label="uploads the app sees" />
            <Readout
              value={String(lost(s))}
              label="uploads lost for good"
              tone={lost(s) > 0 ? 'bad' : 'neutral'}
            />
          </div>
        </>
      }
    >
      <Scene still={still}>
        <div className="boxes boxes--3">
          <Place
            name={c ? `Container ${c.id}` : 'Container'}
            kind="process"
            stack
            empty="deleted"
            {...(c ? { word: 'running' } : { state: 'stale', word: 'none' })}
          >
            {c && (
              <Token id="app" rev={c.id}>
                sees <strong>{seen.length}</strong> {seen.length === 1 ? 'upload' : 'uploads'} and{' '}
                {c.edited ? 'the changed' : 'the original'} app.conf
              </Token>
            )}
          </Place>
          <Place
            name={c ? `Writable layer of container ${c.id}` : 'Writable layer'}
            stack
            empty={c ? 'empty' : 'deleted with the container'}
          >
            {c?.edited && (
              <Token
                id="conf-copy"
                from="conf"
                {...(sim.event?.type === 'edit' && { state: 'new' })}
              >
                app.conf, copied and changed
              </Token>
            )}
            {c && photos(c.layer, old)}
          </Place>
          <Place name="Image, read-only" kind="store" stack>
            <Token id="conf">app.conf</Token>
          </Place>
        </div>
        {storage !== 'layer' && <p className="viz__stage">Outside the container</p>}
        {storage === 'named' && (
          <Place
            name="Volume uploads"
            kind="store"
            empty={s.named ? 'empty' : 'deleted'}
            {...(!s.named && { state: 'stale', word: 'gone' })}
          >
            {photos(s.named ?? [], old)}
          </Place>
        )}
        {storage === 'bind' && (
          <Place name="Host folder ./uploads" kind="store">
            {photos(s.host, old)}
          </Place>
        )}
        {storage === 'tmpfs' && (
          <Place name="Memory, as a tmpfs" empty={c ? 'empty' : 'gone with the container'}>
            {c && photos(c.memory, old)}
          </Place>
        )}
        {storage === 'anonymous' && (
          <div className="boxes boxes--3">
            {s.anonymous.length === 0 && (
              <Place name="Volumes without a name" kind="store" empty="deleted">
                {null}
              </Place>
            )}
            {s.anonymous.map((v) => (
              <Place
                key={v.name}
                name={`Volume ${v.name}`}
                kind="store"
                {...(v.container === null
                  ? { state: 'stale', word: 'left behind' }
                  : { word: `used by container ${v.container}` })}
              >
                {photos(v.files, old)}
              </Place>
            ))}
          </div>
        )}
      </Scene>
      <SimPlayer sim={sim} />
      <PredictOnce sim={sim} />
      <SimActions
        sim={sim}
        label="In the app"
        actions={[
          { label: 'Upload a photo', event: { type: 'upload' } },
          { label: 'Change app.conf', event: { type: 'edit' } },
        ]}
      />
      <SimActions
        sim={sim}
        label="docker compose"
        actions={[
          { label: 'restart', event: { type: 'restart' } },
          c
            ? { label: 'up -d, new image', event: { type: 'recreate' } }
            : { label: 'up -d', event: { type: 'up' } },
          { label: 'down', event: { type: 'down' } },
          { label: 'down -v', event: { type: 'down-v' } },
        ]}
      />
    </SimColumns>
  )
}

// ---------- Small views for the Learn steps ----------

/** Learn step 1: a file of the image is copied whole before its first change. */
export function DockerCopyUp() {
  return (
    <MachineView<CopyState, CopyEvent>
      id="docker-copy-up"
      machine={COPY_UP}
      label="The app"
      actions={() => [
        { label: 'Reads a row', event: { type: 'read' } },
        { label: 'Changes a row', event: { type: 'change' } },
        { label: 'Deletes the file', event: { type: 'delete' } },
      ]}
    >
      {(s) => (
        <div className="boxes boxes--3">
          <Place
            name="Writable layer"
            stack
            word={s.copy === 'copied' ? `${FILE_MB} MB` : 'almost nothing'}
          >
            {s.copy === 'copied' && (
              <Token
                id="copy"
                from="original"
                {...(s.read ? { state: 'active', word: 'read' } : { word: `${s.changes} changed` })}
              >
                stock.db, the copy
              </Token>
            )}
            {s.copy === 'deleted' && <Token id="mark">mark: stock.db is deleted</Token>}
          </Place>
          <Place name="Layer of the image, read-only" kind="store" stack word={`${FILE_MB} MB`}>
            <Token
              id="original"
              {...(s.copy !== 'none'
                ? { state: 'stale', word: 'hidden' }
                : s.read
                  ? { state: 'active', word: 'read' }
                  : { word: 'visible' })}
            >
              stock.db
            </Token>
          </Place>
        </div>
      )}
    </MachineView>
  )
}

const SOURCE_OPTIONS = [
  { value: 'name', label: 'pgdata' },
  { value: 'path', label: './pgdata' },
  { value: 'none', label: 'nothing' },
] as const

/** Learn step 2: the text before the colon decides what is mounted. */
export function DockerMountKinds() {
  const [source, setSource] = useState<Source>('name')
  const m = SOURCES[source]
  return (
    <ChoiceView
      id="docker-mount-kinds"
      controls={
        <Choice
          label="Before the colon there is"
          options={SOURCE_OPTIONS}
          value={source}
          onChange={setSource}
        />
      }
      note={m.note}
    >
      <CodePanel label="compose.yaml, volumes of postgres" lines={[m.yaml]} />
      <Place name="That makes" kind="store" stack word={m.kind}>
        <Token id="where" rev={source}>
          On the host: <strong>{m.host}</strong>
        </Token>
        <Token id="start" rev={source}>
          At the first start: {m.start}
        </Token>
      </Place>
    </ChoiceView>
  )
}

/** Learn step 3: each new container leaves a volume behind. */
export function DockerVolumePile() {
  return (
    <MachineView<PileState, PileEvent>
      id="docker-volume-pile"
      machine={PILE}
      actions={() => [
        { label: 'docker rm -f, docker run', event: { type: 'replace' } },
        { label: 'docker volume prune', event: { type: 'prune' } },
      ]}
    >
      {(s) => (
        <div className="boxes boxes--3">
          <Place name="Container cache" kind="process">
            <Token id="cache" rev={s.made}>
              /data is volume <strong>{VOLUME_IDS[s.made - 1]}</strong>
            </Token>
          </Place>
          <Place
            name="Volumes on the host"
            kind="store"
            stack
            word={`${leftBehind(s)} left behind`}
          >
            {VOLUME_IDS.slice(s.pruned, s.made).map((id) => (
              <Token
                key={id}
                id={id}
                {...(id === VOLUME_IDS[s.made - 1]
                  ? { word: 'in use' }
                  : { state: 'stale', word: 'dangling' })}
              >
                {id}
              </Token>
            ))}
          </Place>
        </div>
      )}
    </MachineView>
  )
}

/** Learn step 4: a file in a tmpfs is paid for with memory. */
export function DockerTmpfsMemory() {
  const [file, setFile] = useState(100)
  const m = memory(file)
  return (
    <ChoiceView
      id="docker-tmpfs-memory"
      controls={
        <Slider
          label="Export written to /tmp"
          min={0}
          max={400}
          step={50}
          value={file}
          onChange={setFile}
          format={(n) => `${n} MB`}
        />
      }
      note={
        m.killed
          ? `${m.used} MB is over the limit of ${LIMIT_MB} MB. The kernel kills the process with exit code 137, although the app itself never grew. Big files belong in a volume.`
          : `The app needs ${APP_MB} MB and the file ${file} MB. Both count toward mem_limit, because a tmpfs is memory and not disk.`
      }
    >
      <Place
        name="Memory of api, mem_limit 512m"
        stack
        {...(m.killed
          ? { state: 'failed' as const, word: 'OOM killed' }
          : { word: `${m.used} of ${LIMIT_MB} MB` })}
      >
        <Token id="app" word={`${APP_MB} MB`}>
          the app itself
        </Token>
        <Token id="tmp" rev={file} word={`${file} MB`}>
          /tmp/export.csv
        </Token>
      </Place>
      <p className="viz__note">Example sizes, on a host without swap.</p>
    </ChoiceView>
  )
}

/** Learn step 5: the owner is copied once, into an empty volume. */
export function DockerVolumeOwner() {
  return (
    <MachineView<OwnerState, OwnerEvent>
      id="docker-volume-owner"
      machine={OWNER}
      actions={() => [
        { label: 'Start v1', event: { type: 'v1' } },
        { label: 'Start v2', event: { type: 'v2' } },
        { label: 'chown the volume to 10001', event: { type: 'chown' } },
      ]}
    >
      {(s) => (
        <div className="boxes boxes--3">
          <Place
            name={s.version === 0 ? 'App' : `App v${s.version}`}
            kind="process"
            stack
            empty="not started"
          >
            {s.version !== 0 && (
              <Token
                id="process"
                rev={`${s.version} ${canWrite(s)}`}
                {...(canWrite(s)
                  ? { state: 'active' as const, word: 'can write' }
                  : { state: 'failed' as const, word: 'permission denied' })}
              >
                user <strong>{s.version === 1 ? 0 : 10001}</strong>
              </Token>
            )}
          </Place>
          <Place name="Volume reports" kind="store" stack empty="does not exist yet">
            {s.volume && (
              <Token id="folder" rev={s.volume.owner}>
                /data/reports and its files, owner <strong>{s.volume.owner}</strong>
              </Token>
            )}
          </Place>
        </div>
      )}
    </MachineView>
  )
}
