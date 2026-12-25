import { useState } from 'react'

import { Legend, Readout, Slider, Toggle } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import {
  CORE_STEPS,
  formatGb,
  HEAP_STEPS_GB,
  memory,
  NEED_PER_TASK_GB,
  note,
  RESERVED_GB,
} from './models/spark-memory-spill'

export default function SparkMemorySpill() {
  const [heapIndex, setHeapIndex] = useState(1)
  const [coreIndex, setCoreIndex] = useState(2)
  const [cached, setCached] = useState(false)
  const heap = HEAP_STEPS_GB[heapIndex] ?? 8
  const cores = CORE_STEPS[coreIndex] ?? 4
  const m = memory(heap, cores, cached)
  const parts = [
    { name: 'reserved', gb: RESERVED_GB, cls: 'sw-cat-4' },
    { name: 'user', gb: m.user, cls: 'sw-cat-1' },
    { name: 'cached', gb: m.cachedKept, cls: 'sw-cat-2' },
    { name: 'execution', gb: m.execution, cls: 'sw-cat-3' },
    { name: 'free', gb: m.free, cls: 'sw-off' },
  ]

  return (
    <VisualFrame id="spark-memory-spill">
      {() => (
        <>
          <div className="controls">
            <Slider
              label="Executor heap"
              min={0}
              max={HEAP_STEPS_GB.length - 1}
              value={heapIndex}
              onChange={setHeapIndex}
              format={(i) => `${HEAP_STEPS_GB[i] ?? 0} GB`}
            />
            <Slider
              label="Executor cores"
              min={0}
              max={CORE_STEPS.length - 1}
              value={coreIndex}
              onChange={setCoreIndex}
              format={(i) => String(CORE_STEPS[i] ?? 0)}
            />
            <Toggle label="Cache customers" pressed={cached} onChange={setCached} />
          </div>
          <div className="memory-bar" aria-hidden="true">
            {parts.map((p) => (
              <span key={p.name} className={p.cls} style={{ flexGrow: p.gb }} />
            ))}
          </div>
          <Legend
            items={parts.map((p) => ({ label: `${p.name} ${formatGb(p.gb)}`, swatch: p.cls }))}
          />
          <div className="readouts">
            <Readout value={formatGb(m.perTask)} label="execution memory per task" />
            <Readout
              value={formatGb(m.spillPerTask)}
              label={`spilled per task (sort needs ${NEED_PER_TASK_GB} GB)`}
              tone={m.spillPerTask > 0 ? 'bad' : 'good'}
            />
            <Readout value={formatGb(m.evicted)} label="cached blocks evicted" />
          </div>
          <p className="viz__note" aria-live="polite">
            {note(m)} Sizes are an example.
          </p>
        </>
      )}
    </VisualFrame>
  )
}
