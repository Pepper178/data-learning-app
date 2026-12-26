import { useState } from 'react'

import { Choice } from './kit/controls'
import { useSim } from './kit/useSim'
import { MiniView, SimView, Worked } from './model-parts'
import {
  boundary,
  CODE,
  lines,
  machines,
  merge,
  mergeTables,
  scdTables,
  shown,
  sold,
  types,
} from './models/model-scd2'

function Sim({ type, onType }: { type: 1 | 2; onType: (t: 1 | 2) => void }) {
  const sim = useSim(machines[type])
  const s = sim.state.s
  const extra = shown(s) - sold(s)
  return (
    <SimView
      id="model-scd2"
      sim={sim}
      chooser={
        <Choice
          label="Dimension type"
          options={[
            { value: '1', label: 'Type 1' },
            { value: '2', label: 'Type 2' },
          ]}
          value={type === 1 ? '1' : '2'}
          onChange={(v) => onType(v === '1' ? 1 : 2)}
        />
      }
      tables={scdTables(s)}
      codeLabel="The change"
      code={CODE[type]}
      current={lines(type, sim.event?.type)}
      stats={[
        { value: String(sold(s)), label: 'euros sold' },
        {
          value: s.asked ? String(shown(s)) : 'not run',
          label: 'euros in the report',
          tone: !s.asked ? 'neutral' : extra > 0 ? 'bad' : 'good',
        },
      ]}
      note={`Days are example days in 2026, written month-day.${
        type === 2 ? ' This report joins on the customer and the sale date, not on the key.' : ''
      }`}
      actions={[
        { label: 'Load a sale', event: { type: 'sale' } },
        { label: 'Customer moves', event: { type: 'move' } },
        { label: 'Run the report', event: { type: 'report' } },
      ]}
      breaks={[
        { label: 'Insert an overlap', event: { type: 'overlap' } },
        { label: 'Add the constraint', event: { type: 'guard' } },
      ]}
    />
  )
}

export default function ModelScd2() {
  const [type, setType] = useState<1 | 2>(2)
  return <Sim key={type} type={type} onType={setType} />
}

// Small views for the Learn steps.

export function ModelScdTypes() {
  return (
    <Worked
      id="model-scd-types"
      label="Merchant moves to Ghent"
      options={[
        { value: '1', label: 'Type 1' },
        { value: '2', label: 'Type 2' },
        { value: '3', label: 'Type 3' },
      ]}
      view={types}
    />
  )
}

export function ModelAsofBoundary() {
  return (
    <Worked
      id="model-asof-boundary"
      label="Join condition"
      options={[
        { value: 'half', label: 'half open' },
        { value: 'closed', label: 'BETWEEN' },
      ]}
      view={boundary}
    />
  )
}

export function ModelScdMerge() {
  const sim = useSim(merge)
  return (
    <MiniView
      id="model-scd-merge"
      sim={sim}
      label="The load"
      tables={mergeTables(sim.state)}
      actions={[
        { label: 'Close the old row', event: { type: 'close' } },
        { label: 'Insert the new row', event: { type: 'insert' } },
        { label: 'Commit', event: { type: 'commit' } },
        { label: 'Roll back', event: { type: 'rollback' } },
      ]}
    />
  )
}
