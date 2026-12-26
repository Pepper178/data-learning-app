import { useSim } from './kit/useSim'
import { MiniView, SimView, Worked } from './model-parts'
import {
  cities,
  dependency,
  guard,
  GUARD_CODE,
  guardTables,
  machine,
  normalCode,
  normalForm,
  normalLines,
  normalTables,
  target,
} from './models/model-normalize'

export default function ModelNormalize() {
  const sim = useSim(machine)
  const s = sim.state.s
  const n = cities(s).length
  return (
    <SimView
      id="model-normalize"
      sim={sim}
      tables={normalTables(s)}
      codeLabel={s.split ? 'After the split' : 'Wide table'}
      code={normalCode(s, sim.event?.type === 'move')}
      current={normalLines(sim.event?.type)}
      stats={[
        { value: String(n), label: 'cities stored for Ana', tone: n > 1 ? 'bad' : 'good' },
        { value: String(s.wrote), label: 'rows the last action wrote' },
      ]}
      note="Example rows."
      actions={[
        { label: `Move Ana to ${target(s)}`, event: { type: 'move' } },
        { label: 'Repair all copies', event: { type: 'fix' } },
        { label: 'Split the table', event: { type: 'split' } },
      ]}
      breaks={[
        { label: 'Delete order 103', event: { type: 'delete' } },
        { label: 'Add Cleo, no order', event: { type: 'add' } },
      ]}
    />
  )
}

// Small views for the Learn steps.

export function ModelFdCheck() {
  return (
    <Worked
      id="model-fd-check"
      label="Claimed dependency"
      options={[
        { value: 'city', label: 'customer_id -> city' },
        { value: 'back', label: 'city -> customer_id' },
        { value: 'order', label: 'order_id -> customer_id' },
      ]}
      view={dependency}
    />
  )
}

export function ModelNfSteps() {
  return (
    <Worked
      id="model-nf-steps"
      label="Normal form"
      options={[
        { value: '1nf', label: '1NF' },
        { value: '2nf', label: '2NF' },
        { value: '3nf', label: '3NF' },
      ]}
      view={normalForm}
    />
  )
}

export function ModelConstraintGuard() {
  const sim = useSim(guard)
  return (
    <MiniView
      id="model-constraint-guard"
      sim={sim}
      label="Write a row"
      tables={guardTables(sim.state)}
      code={GUARD_CODE}
      actions={[
        { label: 'Order for customer 99', event: { type: 'orphan' } },
        { label: 'Total of -5', event: { type: 'negative' } },
        { label: 'No customer at all', event: { type: 'missing' } },
      ]}
    />
  )
}
