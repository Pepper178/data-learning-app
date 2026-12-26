import { useState } from 'react'

import { Toggle } from './kit/controls'
import { useSim } from './kit/useSim'
import { SimView, Worked } from './model-parts'
import {
  addColumn,
  code,
  conformed,
  lateTables,
  lines,
  machines,
  source,
  total,
  upsert,
} from './models/model-late-arrivals'

function Sim({ keyed, onKeyed }: { keyed: boolean; onKeyed: (k: boolean) => void }) {
  const sim = useSim(machines[keyed ? 'keyed' : 'plain'])
  const s = sim.state.s
  return (
    <SimView
      id="model-late-arrivals"
      sim={sim}
      chooser={<Toggle label="Unique sale_id" pressed={keyed} onChange={onKeyed} />}
      tables={lateTables(s)}
      codeLabel="Load of one sale"
      code={code(keyed, sim.event?.type === 'current')}
      current={lines(sim.event?.type, s)}
      stats={[
        { value: String(source(s)), label: 'euros sold in the source' },
        {
          value: String(total(s)),
          label: 'euros in fact_sales',
          tone: total(s) === source(s) ? 'good' : 'bad',
        },
      ]}
      note="Changing the key restarts the queue."
      actions={[{ label: 'Load next record', event: { type: 'next' } }]}
      breaks={[
        { label: 'Use the current row', event: { type: 'current' } },
        { label: 'Rerun the sales load', event: { type: 'rerun' } },
      ]}
    />
  )
}

export default function ModelLateArrivals() {
  const [keyed, setKeyed] = useState(true)
  return <Sim key={String(keyed)} keyed={keyed} onKeyed={setKeyed} />
}

// Small views for the Learn steps.

export function ModelUpsertLoad() {
  return (
    <Worked
      id="model-upsert-load"
      label="Load the resent file with"
      options={[
        { value: 'insert', label: 'INSERT' },
        { value: 'nothing', label: 'DO NOTHING' },
        { value: 'update', label: 'DO UPDATE' },
      ]}
      view={upsert}
    />
  )
}

export function ModelConformed() {
  return (
    <Worked
      id="model-conformed"
      label="Product categories"
      options={[
        { value: 'local', label: 'one per team' },
        { value: 'shared', label: 'conformed' },
      ]}
      view={conformed}
    />
  )
}

export function ModelAddColumn() {
  return (
    <Worked
      id="model-add-column"
      label="Schema change"
      options={[
        { value: 'constant', label: 'constant default' },
        { value: 'volatile', label: 'volatile default' },
        { value: 'rename', label: 'rename' },
      ]}
      view={addColumn}
    />
  )
}
