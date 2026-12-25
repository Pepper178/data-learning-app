// The parts every Spark scene shares, so a driver, an executor or a shuffle file has one
// look and one name in all lessons.
import type { ReactNode } from 'react'

import { Place, Token } from './kit/Scene'
import {
  blocks,
  CORES_EACH,
  EXECUTORS,
  formatMb,
  range,
  ready,
  running,
  spills,
  taskMb,
  type ClusterConfig,
  type ClusterState,
  type ExecutorName,
  type Task,
} from './models/spark-cluster'
import { keyName } from './models/spark-hash'

/** Part of a file or of a partition: a shuffle block, a row group, a run of rows. */
export function Segment({ on = false, children }: { on?: boolean; children: ReactNode }) {
  return (
    <span className={`seg${on ? ' is-on' : ''}`}>
      {on && <span aria-hidden="true">▶ </span>}
      {children}
    </span>
  )
}

interface PartProps {
  config: ClusterConfig
  state: ClusterState
}

/** Tasks that wait for a core. */
export function Driver({ config, state, name = 'Driver' }: PartProps & { name?: string }) {
  const waiting = state.tasks.filter((t) => t.status === 'waiting')
  const blocked = waiting.length > 0 && ready(state).length < waiting.length
  return (
    <Place
      name={name}
      kind="process"
      word={waiting.length > 0 ? `${waiting.length} tasks wait` : 'no task waits'}
      empty={state.planned ? 'every task has run or runs now' : 'plans the reduce stage next'}
    >
      {waiting.map((t) => (
        <Token
          key={t.id}
          id={t.id}
          {...(blocked && t.kind === 'reduce' && { state: 'waiting', word: 'waits for map' })}
        >
          <strong>{t.id}</strong> · {reads(config, t)}
        </Token>
      ))}
    </Place>
  )
}

function reads(c: ClusterConfig, t: Task): string {
  // Counts per key are tiny: their size says nothing.
  if (t.kind === 'reduce')
    return c.combine ? range(t.reads) : `${range(t.reads)}, ${formatMb(taskMb(c, t))}`
  return (c.input[t.reads[0] ?? 0] ?? []).map(keyName).join(' ')
}

/** An executor with its cores; a core runs one task at a time. */
export function Executor({ config, state, name }: PartProps & { name: ExecutorName }) {
  const up = state.alive.includes(name)
  const here = running(state).filter((t) => t.on === name)
  return (
    <Place
      name={name}
      kind="process"
      stack
      empty="process gone"
      {...(up ? {} : { state: 'failed', word: 'lost' })}
    >
      {up &&
        Array.from({ length: CORES_EACH }, (_, core) => {
          const t = here.find((x) => x.core === core)
          return t ? (
            <Token key={t.id} id={t.id} state="active" word={spills(config, t) ? 'spills' : 'runs'}>
              core {core + 1}: <strong>{t.id}</strong> · {reads(config, t)}
            </Token>
          ) : (
            <Token key={core} id={`${name}-core-${core}`} state="stale" word="free">
              core {core + 1}
            </Token>
          )
        })}
    </Place>
  )
}

/** The shuffle files on an executor's disk; blocks that a running task fetches are marked. */
export function LocalDisk({ config, state, name }: PartProps & { name: ExecutorName }) {
  const wanted = new Set(
    running(state)
      .filter((t) => t.kind === 'reduce')
      .flatMap((t) => t.reads),
  )
  const up = state.alive.includes(name)
  return (
    <Place
      name={`Local disk ${EXECUTORS.indexOf(name) + 1}`}
      kind="store"
      empty={up ? 'no shuffle file' : 'gone with the executor'}
      {...(up ? {} : { state: 'failed', word: 'lost' })}
    >
      {state.files
        .filter((f) => f.on === name)
        .map((f) => (
          <Token key={f.map} id={`file-${f.map}`} from={`map ${f.map}`}>
            file of <strong>map {f.map}</strong>{' '}
            {blocks(config, f.map).map((b) => (
              <Segment key={b.partition} on={wanted.has(b.partition)}>
                p{b.partition}: {b.keys.map(keyName).join(' ')}
              </Segment>
            ))}
          </Token>
        ))}
    </Place>
  )
}

/** What the reduce tasks have finished. */
export function Output({ config, state }: PartProps) {
  return (
    <Place name="Output" kind="store" empty="nothing yet">
      {state.tasks
        .filter((t) => t.kind === 'reduce' && t.status === 'done')
        .map((t) => (
          <Token key={t.id} id={t.id} {...(spills(config, t) && { word: 'spilled' })}>
            {t.id} · {config.combine ? range(t.reads) : formatMb(taskMb(config, t))}
          </Token>
        ))}
    </Place>
  )
}

export function Executors(props: PartProps) {
  return (
    <div className="boxes">
      {EXECUTORS.map((name) => (
        <Executor key={name} {...props} name={name} />
      ))}
    </div>
  )
}

export function LocalDisks(props: PartProps) {
  return (
    <div className="boxes">
      {EXECUTORS.map((name) => (
        <LocalDisk key={name} {...props} name={name} />
      ))}
    </div>
  )
}
