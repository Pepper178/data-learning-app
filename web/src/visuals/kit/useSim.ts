import { useEffect, useState } from 'react'

import { send, stateOf, type History, type Machine } from './sim'

export interface Sim<S, E> {
  state: S
  /** The state before the last event, to show what changed; null at the start. */
  before: S | null
  history: History<S, E>
  /** What the last event did, or the machine's intro. */
  note: string
  /** The last event, e.g. to mark its line in a CodePanel. */
  event: E | null
  can: (event: E) => boolean
  /** The learner acts: stops playing and applies the event if it is possible. */
  send: (event: E) => void
  canForward: boolean
  forward: () => void
  back: () => void
  reset: () => void
  playing: boolean
  togglePlay: () => void
}

/** Runs a machine in a visual. `interval` is the time between steps while playing. */
export function useSim<S, E>(machine: Machine<S, E>, interval = 3000): Sim<S, E> {
  const [history, setHistory] = useState<History<S, E>>([])
  const [wantsPlay, setWantsPlay] = useState(false)
  const state = stateOf(machine, history)
  const next = machine.next(state)
  const playing = wantsPlay && next !== null

  useEffect(() => {
    if (!playing) return
    const timer = window.setTimeout(() => {
      setHistory((h) => {
        const event = machine.next(stateOf(machine, h))
        return event === null ? h : send(machine, h, event)
      })
    }, interval)
    return () => window.clearTimeout(timer)
  }, [playing, history, machine, interval])

  const act = (change: (h: History<S, E>) => History<S, E>) => {
    setWantsPlay(false)
    setHistory(change)
  }

  return {
    state,
    before: history.length === 0 ? null : stateOf(machine, history.slice(0, -1)),
    history,
    note: history.at(-1)?.note ?? machine.intro,
    event: history.at(-1)?.event ?? null,
    can: (event) => machine.step(state, event) !== null,
    send: (event) => act((h) => send(machine, h, event)),
    canForward: next !== null,
    forward: () => {
      if (next !== null) act((h) => send(machine, h, next))
    },
    back: () => act((h) => h.slice(0, -1)),
    reset: () => act(() => []),
    playing,
    togglePlay: () => setWantsPlay(!playing),
  }
}
