import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { runs, SCAN_GB, type CacheGb, type Cns, type Event } from './models/ds-cache-warmup'

const CNS = [
  { value: '1', label: '1 CN' },
  { value: '3', label: '3 CNs' },
] as const
const CACHES = [
  { value: '0', label: 'none' },
  { value: '6', label: '6 GB' },
  { value: '24', label: '24 GB' },
] as const
const EVENTS = [
  { value: 'none', label: 'Nothing' },
  { value: 'restart', label: 'Restart CNs' },
  { value: 'new-node', label: 'Replace CNs' },
] as const

const CODE = [
  'CREATE STORAGE VOLUME def_volume TYPE = S3',
  '  LOCATIONS = ("s3://starrocks-data/")',
  '  PROPERTIES ("aws.s3.endpoint" = "http://silo:9000");',
  '# cn.conf: the local data cache lives here',
  'storage_root_path = ${STARROCKS_HOME}/storage',
  '# compose.yml: that directory is a named volume',
  '  - starrocks-cn-cache:/opt/starrocks/cn/storage',
  'SELECT order_status, count(*) FROM marts.fct_orders',
  "WHERE order_date >= '2026-01-01' GROUP BY 1;",
]

export default function DsCacheWarmup() {
  const [cns, setCns] = useState<Cns>(1)
  const [cacheGb, setCacheGb] = useState<CacheGb>(24)
  const [event, setEvent] = useState<Event>('none')
  const [step, setStep] = useState(0)
  const all = runs({ cns, cacheGb, event })
  const run = all[step] ?? all[0]
  if (!run) return null
  const reset = () => setStep(0)

  return (
    <VisualFrame id="ds-cache-warmup">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Compute nodes"
              options={CNS}
              value={String(cns) as '1' | '3'}
              onChange={(v) => {
                setCns(Number(v) as Cns)
                reset()
              }}
            />
            <Choice
              label="Cache per CN"
              options={CACHES}
              value={String(cacheGb) as '0' | '6' | '24'}
              onChange={(v) => {
                setCacheGb(Number(v) as CacheGb)
                reset()
              }}
            />
            <Choice
              label="Before run 3"
              options={EVENTS}
              value={event}
              onChange={(v) => {
                setEvent(v)
                reset()
              }}
            />
          </div>
          <StepPlayer
            captions={all.map((r) => `Run ${r.n}: ${r.note}`)}
            step={step}
            onStep={setStep}
          />
          <ol className="box__chips" aria-label="Runs so far">
            {all.slice(0, step + 1).map((r) => (
              <li key={r.n} className={`chip chip--wrap ${r.warm ? 'cat-1' : 'cat-3'}`}>
                Run {r.n}: {r.seconds} s, {r.fromCacheGb} GB from cache, {r.fromS3Gb} GB from S3
              </li>
            ))}
          </ol>
          <CodePanel
            label="Storage volume, cache location and the query"
            lines={CODE}
            current={run.warm ? [4, 6] : [2]}
          />
          <div className="readouts">
            <Readout value={`${run.seconds} s`} label={`run ${run.n} (${SCAN_GB} GB scanned)`} />
            <Readout
              value={run.warm ? 'warm' : 'cold'}
              label="cache"
              tone={run.warm ? 'good' : 'neutral'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
