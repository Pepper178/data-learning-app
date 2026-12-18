import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import { code, outcome, type Threshold } from './models/spark-tuning-knobs'

const THRESHOLDS = [
  { value: '-1', label: '-1 (off)' },
  { value: '10MB', label: '10 MB (default)' },
  { value: '32MB', label: '32 MB' },
] as const

const PARTITIONS = [
  { value: '8', label: '8' },
  { value: '200', label: '200 (default)' },
  { value: '8000', label: '8000' },
] as const

export default function SparkTuningKnobs() {
  const [threshold, setThreshold] = useState<Threshold>('10MB')
  const [partitions, setPartitions] = useState<'8' | '200' | '8000'>('200')
  const [aqe, setAqe] = useState(true)
  const settings = { threshold, partitions: Number(partitions), aqe }
  const r = outcome(settings)

  return (
    <VisualFrame id="spark-tuning-knobs">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="autoBroadcastJoinThreshold"
              options={THRESHOLDS}
              value={threshold}
              onChange={setThreshold}
            />
            <Choice
              label="shuffle.partitions"
              options={PARTITIONS}
              value={partitions}
              onChange={setPartitions}
            />
            <Toggle label="Adaptive Query Execution" pressed={aqe} onChange={setAqe} />
          </div>
          <p className="viz__note">
            orders is 40 GB; customers is 20 MB. The group by shuffles 4 GB.
          </p>
          <CodePanel label="Settings, then the query" lines={code(settings)} current={2} />
          <div className="readouts">
            <Readout
              value={r.join}
              label="join strategy"
              tone={r.join.startsWith('broadcast') ? 'good' : 'neutral'}
            />
            <Readout value={`${r.shuffledGb} GB`} label="data shuffled" />
            <Readout value={String(r.tasks)} label="tasks per shuffle" />
            <Readout
              value={`${r.mbPerTask} MB`}
              label={`per task: ${r.verdict}`}
              tone={r.verdict === 'fine' ? 'good' : 'bad'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
