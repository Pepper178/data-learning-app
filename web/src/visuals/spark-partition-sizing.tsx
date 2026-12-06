import { useState } from 'react'

import { Choice, Readout, Slider, Toggle } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import {
  CORES,
  DATA_GB,
  formatMb,
  note,
  PARTITION_STEPS,
  sizing,
  type Data,
} from './models/spark-partition-sizing'

const DATA = [
  { value: 'daily', label: `Daily, ${DATA_GB.daily} GB` },
  { value: 'backfill', label: `Backfill, ${DATA_GB.backfill} GB` },
] as const

const VERDICT = { tiny: 'too small', ok: 'about right', spill: 'spill risk' } as const

export default function SparkPartitionSizing() {
  const [data, setData] = useState<Data>('daily')
  const [index, setIndex] = useState(1)
  const [aqe, setAqe] = useState(false)
  const configured = PARTITION_STEPS[index] ?? 200
  const s = sizing(data, configured, aqe)

  return (
    <VisualFrame id="spark-partition-sizing">
      {({ narrow }) => (
        <>
          <div className="controls">
            <Choice label="Shuffle data" options={DATA} value={data} onChange={setData} />
            <Slider
              label={narrow ? 'shuffle.partitions' : 'spark.sql.shuffle.partitions'}
              min={0}
              max={PARTITION_STEPS.length - 1}
              value={index}
              onChange={setIndex}
              format={(i) => (PARTITION_STEPS[i] ?? 0).toLocaleString('en-US')}
            />
            <Toggle label="AQE coalescing" pressed={aqe} onChange={setAqe} />
          </div>
          <div className="readouts">
            <Readout value={s.partitions.toLocaleString('en-US')} label="reduce tasks" />
            <Readout
              value={formatMb(s.mbPerTask)}
              label="data per task"
              tone={s.verdict === 'ok' ? 'good' : 'bad'}
            />
            <Readout value={String(s.waves)} label={`waves on ${CORES} cores`} />
            <Readout
              value={VERDICT[s.verdict]}
              label="task size"
              tone={s.verdict === 'ok' ? 'good' : 'bad'}
            />
          </div>
          <p className="viz__note" aria-live="polite">
            {note(s, aqe)} The limits used here (under 8 MB is small, over 1 GB spills) are an
            example rule of thumb.
          </p>
        </>
      )}
    </VisualFrame>
  )
}
