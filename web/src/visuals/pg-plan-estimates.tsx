import { useState } from 'react'

import { Choice, Readout } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import {
  formatRows,
  misestimate,
  note,
  plan,
  SECONDS,
  type Stats,
} from './models/pg-plan-estimates'

const OPTIONS = [
  { value: 'stale', label: 'Stale' },
  { value: 'fresh', label: 'After ANALYZE' },
] as const

export default function PgPlanEstimates() {
  const [stats, setStats] = useState<Stats>('stale')
  const nodes = plan(stats)
  const factor = misestimate(stats)

  return (
    <VisualFrame id="pg-plan-estimates">
      {({ narrow }) => (
        <>
          <div className="controls">
            <Choice label="Statistics" options={OPTIONS} value={stats} onChange={setStats} />
          </div>
          <p className="viz__stage">EXPLAIN ANALYZE, simplified</p>
          <ol className="plan" aria-label="Plan nodes">
            {nodes.map((n) => {
              const off = Math.max(n.est, n.actual) / Math.min(n.est, n.actual) >= 10
              return (
                <li
                  key={n.node}
                  className="box plan__node"
                  style={{ marginInlineStart: `${n.depth * (narrow ? 10 : 24)}px` }}
                >
                  <h4 className="box__title">{n.node}</h4>
                  <div className="box__chips">
                    <span className="chip cat-1">est {formatRows(n.est)}</span>
                    <span className={`chip ${off ? 'cat-3' : 'cat-1'}`}>
                      actual {formatRows(n.actual)}
                    </span>
                    {n.loops && <span className="chip cat-3">loops {formatRows(n.loops)}</span>}
                  </div>
                </li>
              )
            })}
          </ol>

          <div className="readouts">
            <Readout
              value={`${formatRows(Math.round(factor))}×`}
              label="estimate off by, orders scan"
              tone={factor >= 10 ? 'bad' : 'good'}
            />
            <Readout value={nodes[1]?.node ?? ''} label="join chosen" />
            <Readout
              value={`${SECONDS[stats]} s`}
              label="runtime"
              tone={stats === 'stale' ? 'bad' : 'good'}
            />
          </div>
          <p className="viz__note">{note(stats)}</p>
        </>
      )}
    </VisualFrame>
  )
}
