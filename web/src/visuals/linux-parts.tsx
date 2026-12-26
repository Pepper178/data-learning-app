import type { ReactNode } from 'react'

import { Inspector, type Fact } from './kit/Inspector'
import { Scene } from './kit/Scene'
import type { Machine } from './kit/sim'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer, type SimActionsProps } from './kit/SimControls'
import { useSim } from './kit/useSim'
import type { Asked, PredictEvent } from './models/predict-once'
import { PredictOnce } from './predict-once'

interface LinuxSimProps<S, E> {
  machine: Machine<Asked<S>, E | PredictEvent>
  still: boolean
  /** Who acts, and what they can do at any step. */
  label: string
  actions: (s: S) => SimActionsProps<Asked<S>, E | PredictEvent>['actions']
  facts: (s: S) => readonly Fact[]
  code: (s: S, event: E | null) => ReactNode
  children: (s: S) => ReactNode
}

/** Prediction, scene, step player and "break it" buttons; code and values beside them. */
export function LinuxSim<S, E extends object>({
  machine,
  still,
  label,
  actions,
  facts,
  code,
  children,
}: LinuxSimProps<S, E>) {
  const sim = useSim(machine)
  const event = sim.event as E | PredictEvent | null
  const acted =
    event && !('type' in event && (event as PredictEvent).type === 'predict') ? event : null
  return (
    <SimColumns
      side={
        <>
          {code(sim.state.s, acted as E | null)}
          <Inspector
            label="Values"
            facts={facts(sim.state.s)}
            before={sim.before ? facts(sim.before.s) : null}
          />
        </>
      }
    >
      <PredictOnce sim={sim} />
      <Scene still={still}>{children(sim.state.s)}</Scene>
      <SimPlayer sim={sim} />
      <SimActions sim={sim} label={label} actions={actions(sim.state.s)} />
    </SimColumns>
  )
}
