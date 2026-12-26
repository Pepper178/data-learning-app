import { useSim } from './kit/useSim'
import { SimView, Worked } from './model-parts'
import {
  additivity,
  CODE,
  grain,
  grainTables,
  machine,
  total,
  truth,
} from './models/model-grain-fanout'

export default function ModelGrainFanout() {
  const sim = useSim(machine)
  const s = sim.state.s
  return (
    <SimView
      id="model-grain-fanout"
      sim={sim}
      tables={grainTables(s)}
      codeLabel="Query"
      code={CODE[s.query]}
      current={[]}
      stats={[
        {
          value: String(total(s)),
          label: 'sum of items',
          tone: total(s) === truth(s) ? 'good' : 'bad',
        },
        { value: String(truth(s)), label: 'true total of order_items' },
      ]}
      note="Example amounts in euros."
      actions={[
        { label: 'Join payments too', event: { type: 'both' } },
        { label: 'Use sum(DISTINCT)', event: { type: 'distinct' } },
        { label: 'Pre-aggregate', event: { type: 'preagg' } },
        { label: 'Items only', event: { type: 'items' } },
      ]}
      breaks={[{ label: 'Add a second 50 order', event: { type: 'twin' } }]}
    />
  )
}

// Small views for the Learn steps.

export function ModelGrainDeclare() {
  return (
    <Worked
      id="model-grain-declare"
      label="One row is"
      options={[
        { value: 'line', label: 'an order line' },
        { value: 'order', label: 'an order' },
        { value: 'day', label: 'a product and day' },
      ]}
      view={grain}
    />
  )
}

export function ModelAdditivity() {
  return (
    <Worked
      id="model-additivity"
      label="Add up"
      options={[
        { value: 'warehouse', label: 'across warehouses' },
        { value: 'day', label: 'across days' },
        { value: 'ratio', label: 'a ratio' },
      ]}
      view={additivity}
    />
  )
}
