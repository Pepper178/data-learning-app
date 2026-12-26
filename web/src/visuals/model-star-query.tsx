import { useSim } from './kit/useSim'
import { SimView, Worked } from './model-parts'
import {
  code,
  dates,
  keys,
  lines,
  loaded,
  machine,
  reported,
  shape,
  starTables,
} from './models/model-star-query'

export default function ModelStarQuery() {
  const sim = useSim(machine)
  const s = sim.state.s
  const gap = loaded(s) - reported(s)
  return (
    <SimView
      id="model-star-query"
      sim={sim}
      tables={starTables(s)}
      codeLabel="Load and report"
      code={code(s.unknown)}
      current={lines(sim.event?.type)}
      stats={[
        { value: String(loaded(s)), label: 'euros loaded' },
        {
          value: s.asked ? String(gap) : 'not run',
          label: 'euros missing from the report',
          tone: !s.asked ? 'neutral' : gap > 0 ? 'bad' : 'good',
        },
      ]}
      note="Example rows, shown one at a time; the INSERT loads all of staging. dim_product has P1 as key 1 and P2 as key 2."
      actions={[
        { label: 'Load next line', event: { type: 'load' } },
        { label: 'Run the report', event: { type: 'query' } },
        { label: 'Add unknown member', event: { type: 'unknown' } },
      ]}
      breaks={[{ label: 'Delete customer 42', event: { type: 'delete' } }]}
    />
  )
}

// Small views for the Learn steps.

export function ModelSurrogateKey() {
  return (
    <Worked
      id="model-surrogate-key"
      label="Facts join on"
      options={[
        { value: 'natural', label: 'the source id' },
        { value: 'surrogate', label: 'a surrogate key' },
      ]}
      view={keys}
    />
  )
}

export function ModelDateDim() {
  return (
    <Worked
      id="model-date-dim"
      label="Group by"
      options={[
        { value: 'weekend', label: 'weekend' },
        { value: 'month', label: 'month' },
        { value: 'fiscal', label: 'fiscal quarter' },
      ]}
      view={dates}
    />
  )
}

export function ModelStarShapes() {
  return (
    <Worked
      id="model-star-shapes"
      label="Merchant dimension"
      options={[
        { value: 'star', label: 'star' },
        { value: 'snowflake', label: 'snowflake' },
      ]}
      view={shape}
    />
  )
}
