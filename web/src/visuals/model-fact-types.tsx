import { useSim } from './kit/useSim'
import { SimView, Worked } from './model-parts'
import {
  CODE,
  factless,
  factTables,
  lag,
  lines,
  machine,
  snapshotGap,
} from './models/model-fact-types'

export default function ModelFactTypes() {
  const sim = useSim(machine)
  const s = sim.state.s
  return (
    <SimView
      id="model-fact-types"
      sim={sim}
      tables={factTables(s)}
      codeLabel="What each event runs"
      code={CODE}
      current={lines(sim.event?.type)}
      stats={[
        { value: `May ${s.day}`, label: 'today' },
        { value: String(s.stock), label: 'lamps in the warehouse' },
      ]}
      note="One product, the lamp. Each order takes 2."
      actions={[
        { label: 'Place an order', event: { type: 'place' } },
        { label: 'Pay', event: { type: 'pay' } },
        { label: 'Ship', event: { type: 'ship' } },
        { label: 'Promote the lamp', event: { type: 'promote' } },
        { label: 'End the day', event: { type: 'close' } },
      ]}
      breaks={[{ label: 'Retry the daily job', event: { type: 'retry' } }]}
    />
  )
}

// Small views for the Learn steps.

export function ModelSnapshotGap() {
  return (
    <Worked
      id="model-snapshot-gap"
      label="Stock on a quiet day, from"
      options={[
        { value: 'moves', label: 'movements' },
        { value: 'snapshot', label: 'a snapshot' },
      ]}
      view={snapshotGap}
    />
  )
}

export function ModelMilestoneLag() {
  return (
    <Worked
      id="model-milestone-lag"
      label="Ask for"
      options={[
        { value: 'avg', label: 'average lag' },
        { value: 'open', label: 'open orders' },
      ]}
      view={lag}
    />
  )
}

export function ModelFactless() {
  return (
    <Worked
      id="model-factless"
      label="Ask"
      options={[
        { value: 'sales', label: 'sales alone' },
        { value: 'factless', label: 'with promotions' },
      ]}
      view={factless}
    />
  )
}
