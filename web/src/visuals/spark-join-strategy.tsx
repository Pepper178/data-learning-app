import { useState } from 'react'

import { Readout, Slider, Toggle } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import { formatMb, joinPlan, SIZE_NAMES, SIZES_MB } from './models/spark-join-strategy'

export default function SparkJoinStrategy() {
  const [index, setIndex] = useState(0)
  const [hint, setHint] = useState(false)
  const size = SIZES_MB[index] ?? 5
  const p = joinPlan(size, hint)

  return (
    <VisualFrame id="spark-join-strategy">
      {() => (
        <>
          <div className="controls">
            <Slider
              label="Smaller side"
              min={0}
              max={SIZES_MB.length - 1}
              value={index}
              onChange={setIndex}
              format={(i) => formatMb(SIZES_MB[i] ?? 5)}
            />
            <Toggle label="broadcast() hint" pressed={hint} onChange={setHint} />
          </div>
          <pre className="viz__code">
            <code>{`orders.join(${hint ? 'F.broadcast(dim)' : 'dim'}, "key")   # orders: 2 TB`}</code>
          </pre>
          <div className="readouts">
            <Readout value={SIZE_NAMES[size] ?? ''} label="smaller side" />
            <Readout
              value={p.strategy === 'fails' ? 'job fails' : p.strategy}
              label="join strategy"
              tone={p.strategy === 'fails' ? 'bad' : 'neutral'}
            />
            <Readout value={formatMb(p.shuffledMb)} label="shuffled" />
            <Readout value={formatMb(p.broadcastMb)} label="sent to 50 executors" />
          </div>
          <p className="viz__note" aria-live="polite">
            {p.risk}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
