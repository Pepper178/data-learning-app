import { SimActions, SimButton, SimCaption, type SimActionsProps } from './SimControls'
import type { Sim } from './useSim'

interface MiniSimProps<S, E> {
  sim: Sim<S, E>
  /** Who acts, e.g. "Session A". */
  label: string
  /** The one to three actions this Learn step is about. */
  actions: SimActionsProps<S, E>['actions']
}

/** Controls for a small scene in a Learn step: its actions, Back and Reset, and the note. */
export function MiniSim<S, E>({ sim, label, actions }: MiniSimProps<S, E>) {
  const atStart = sim.history.length === 0
  return (
    <div className="stepper" data-mini-sim>
      <SimActions sim={sim} label={label} actions={actions} />
      <div className="sim-actions" role="group" aria-label="Step controls">
        <SimButton onClick={sim.back} disabled={atStart}>
          Back
        </SimButton>
        <SimButton onClick={sim.reset} disabled={atStart}>
          Reset
        </SimButton>
      </div>
      <SimCaption sim={sim} />
    </div>
  )
}
