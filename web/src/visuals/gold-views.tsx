import { useState } from 'react'

import { Rows, Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Slider, Toggle } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import { jobTable, MV, SILVER, slice, STREAM } from './models/gold-views'

/** Learn step 1: the view runs its query again at each read. */
export function ViewReads() {
  const [late, setLate] = useState(false)
  const rows = late ? [...SILVER, { id: 'o4', region: 'EU' }] : [...SILVER]
  return (
    <VisualFrame id="view-reads">
      {({ reducedMotion }) => (
        <>
          <Toggle label="o4 lands in silver" pressed={late} onChange={setLate} />
          <Scene still={reducedMotion}>
            <Place name="silver.orders" kind="store" stack>
              {rows.map((r) => (
                <Token key={r.id} id={`s-${r.id}`}>
                  {r.id} · {r.region}
                </Token>
              ))}
            </Place>
            <Place name="SELECT * FROM gold.orders_eu" stack>
              {slice(rows).map((r) => (
                <Token key={r.id} id={`v-${r.id}`} from={`s-${r.id}`}>
                  {r.id}
                </Token>
              ))}
            </Place>
          </Scene>
          <Say>The view holds no rows. This result is computed now, from silver.</Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: stored results are as old as the last refresh. */
export function MvRefresh() {
  const sim = useSim(MV)
  const s = sim.state
  return (
    <VisualFrame id="mv-refresh">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place name="silver: sum(amount) now" kind="store">
              <Token id="now">{s.silver}</Token>
            </Place>
            <Place name="gold.daily_sales, stored" kind="store">
              <Token
                id="stored"
                rev={s.stored}
                from="now"
                {...(s.stored !== s.silver && { state: 'stale', word: 'behind' })}
              >
                {s.stored}
              </Token>
            </Place>
          </Scene>
          <MiniSim
            sim={sim}
            label="Then"
            actions={[
              { label: 'A sale arrives', event: { type: 'order' } as const },
              { label: 'REFRESH', event: { type: 'refresh' } as const },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: a refresh reads only the new files. */
export function StreamAppend() {
  const sim = useSim(STREAM)
  const s = sim.state
  return (
    <VisualFrame id="stream-append">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place name="Folder" kind="store" stack>
              {Array.from({ length: s.files }, (_, i) => (
                <Token key={i} id={`f${i + 1}`} {...(i >= s.done && { word: 'not read' })}>
                  events-{i + 1}.json
                </Token>
              ))}
            </Place>
            <Place name="Streaming table" kind="store" stack>
              <Token id="rows" rev={s.rows}>
                {s.rows} rows
              </Token>
              <Token id="read" rev={s.read}>
                last refresh read {s.read} {s.read === 1 ? 'file' : 'files'}
              </Token>
            </Place>
          </Scene>
          <MiniSim
            sim={sim}
            label="Then"
            actions={[
              { label: 'A file lands', event: { type: 'file' } as const },
              { label: 'REFRESH', event: { type: 'refresh', full: false } as const },
              { label: 'REFRESH FULL', event: { type: 'refresh', full: true } as const },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: with a plain table, the job's statement decides what a rerun does. */
export function JobRerun() {
  const [statement, setStatement] = useState<'INSERT INTO' | 'CREATE OR REPLACE'>('INSERT INTO')
  const [runs, setRuns] = useState(1)
  return (
    <VisualFrame id="job-rerun">
      {() => (
        <>
          <Choice
            label="The job writes with"
            options={[
              { value: 'INSERT INTO', label: 'INSERT INTO' },
              { value: 'CREATE OR REPLACE', label: 'CREATE OR REPLACE' },
            ]}
            value={statement}
            onChange={setStatement}
          />
          <Slider label="Runs on the same input" min={1} max={3} value={runs} onChange={setRuns} />
          <CodePanel
            label="SQL"
            lines={
              statement === 'INSERT INTO'
                ? ['INSERT INTO main.gold.orders', 'SELECT * FROM main.silver.orders;']
                : [
                    'CREATE OR REPLACE TABLE',
                    '  main.gold.orders AS',
                    'SELECT * FROM main.silver.orders;',
                  ]
            }
          />
          <Rows
            head={['Rows in silver', 'Rows in gold']}
            rows={[[String(SILVER.length), String(jobTable(statement, runs))]]}
          />
          <Say>A plain table holds what your job wrote, so a rerun is your job to get right.</Say>
        </>
      )}
    </VisualFrame>
  )
}
