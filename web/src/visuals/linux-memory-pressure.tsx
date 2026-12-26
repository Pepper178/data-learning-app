import { useState } from 'react'

import { ChoiceView } from './docker-parts'
import { CodePanel } from './kit/CodePanel'
import { Slider, Toggle } from './kit/controls'
import { Place, Token } from './kit/Scene'
import { VisualFrame } from './kit/VisualFrame'
import { LinuxSim } from './linux-parts'
import {
  available,
  CORES,
  free,
  freeOutput,
  load,
  memory,
  NAMES,
  SWAP,
  type MemEvent,
} from './models/linux-memory-pressure'

const CODE = ['cat big_orders.csv > /dev/null', '# loader: +4 GB of memory']
const LINE: Record<MemEvent['type'], number> = { read: 0, grow: 1 }

export default function LinuxMemoryPressure() {
  const [swap, setSwap] = useState(true)
  const [protect, setProtect] = useState(false)
  return (
    <VisualFrame id="linux-memory-pressure">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Toggle label="4 GB of swap" pressed={swap} onChange={setSwap} />
            <Toggle label="postgres adj -1000" pressed={protect} onChange={setProtect} />
          </div>
          <p className="viz__note">
            Simplified: free memory goes first, then cache, then swap, and the score is size alone
            (-1000 means never killed). A real kernel can swap while cache is left, and it adds
            oom_score_adj to the score.
          </p>
          <LinuxSim
            key={`${swap}-${protect}`}
            machine={memory({ swap, protect })}
            still={reducedMotion}
            label="Do"
            actions={() => [
              { label: 'Read a big file', event: { type: 'read' } },
              { label: 'Loader grows', event: { type: 'grow' } },
            ]}
            facts={(m) => [
              { name: 'free', value: `${free(m)} GB` },
              { name: 'buff/cache', value: `${m.cache} GB` },
              { name: 'available', value: `${available(m)} GB` },
              { name: 'swap used', value: swap ? `${m.swapped} of ${SWAP} GB` : 'no swap' },
            ]}
            code={(_, event) => (
              <CodePanel label="what runs" lines={CODE} current={event ? LINE[event.type] : []} />
            )}
          >
            {(m) => (
              <div className="boxes">
                <Place name="Processes, RAM and swap" kind="process" stack>
                  {NAMES.map((n) => (
                    <Token
                      key={n}
                      id={n}
                      rev={m.proc[n]}
                      {...(m.killed === n ? { state: 'failed', word: 'killed' } : {})}
                    >
                      {n}: {m.proc[n]} GB
                    </Token>
                  ))}
                </Place>
                <Place name="16 GB of RAM" stack>
                  <Token id="cache" rev={m.cache} tone="cat-2">
                    page cache: {m.cache} GB
                  </Token>
                  <Token id="free" rev={free(m)}>
                    free: {free(m)} GB
                  </Token>
                  {m.swapped > 0 && (
                    <Token id="swap" rev={m.swapped} state="waiting" word="slow">
                      in swap: {m.swapped} GB
                    </Token>
                  )}
                </Place>
              </div>
            )}
          </LinuxSim>
        </>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

/** Learn step 1: both kinds of task count, only one uses CPU. */
export function LinuxLoadAverage() {
  const [running, setRunning] = useState(2)
  const [blocked, setBlocked] = useState(6)
  const r = load(running, blocked)
  return (
    <ChoiceView
      id="linux-load-average"
      controls={
        <>
          <Slider label="Tasks wanting CPU" min={0} max={8} value={running} onChange={setRunning} />
          <Slider label="Tasks in state D" min={0} max={8} value={blocked} onChange={setBlocked} />
        </>
      }
      note={
        r.load > CORES && r.cpu < 100
          ? 'Load is above the core count, yet CPU is not full: the tasks wait for I/O.'
          : r.load > CORES
            ? 'All cores are busy and more tasks wait.'
            : 'The load fits the cores.'
      }
    >
      <Place name={`A server with ${CORES} cores, steady state`} stack>
        <Token
          id="load"
          rev={r.load}
          {...(r.load > CORES ? { state: 'failed', word: 'high' } : {})}
        >
          load average: <strong>{r.load}.0</strong>
        </Token>
        <Token id="cpu" rev={r.cpu}>
          CPU busy: {r.cpu}%
        </Token>
      </Place>
    </ChoiceView>
  )
}

/** Learn step 2: a program takes memory that the cache was holding. */
export function LinuxFreeOutput() {
  const [asked, setAsked] = useState(false)
  const r = freeOutput(asked)
  const row = (label: string, gb: number) => `${label.padEnd(11)}${String(gb).padStart(3)}Gi`
  return (
    <ChoiceView
      id="linux-free-output"
      controls={<Toggle label="An app takes 8 GB more" pressed={asked} onChange={setAsked} />}
      note={
        asked
          ? 'used grew by 8 GB. The page cache gave up 7 GB and free only 1 GB.'
          : 'Little is free, but most of the cache can be given back, so available is high.'
      }
    >
      <CodePanel
        label="free -h, example"
        lines={[
          row('total', r.total),
          row('used', r.used),
          row('free', r.free),
          row('buff/cache', r.cache),
          row('available', r.available),
        ]}
        current={4}
      />
    </ChoiceView>
  )
}
