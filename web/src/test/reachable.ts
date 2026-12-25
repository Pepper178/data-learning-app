import type { Machine } from '../visuals/kit/sim'

/** Every state a learner can reach with these events, whatever the order. */
export function reachable<S, E>(machine: Machine<S, E>, events: readonly E[], max = 5000): S[] {
  const seen = new Map([[JSON.stringify(machine.initial), machine.initial]])
  for (const s of seen.values()) {
    if (seen.size > max) throw new Error(`more than ${max} states`)
    for (const e of events) {
      const out = machine.step(s, e)
      if (out) seen.set(JSON.stringify(out.state), out.state)
    }
  }
  return [...seen.values()]
}

/** Forward until the end; `answer` is sent whenever Forward waits. */
export function toEnd<S, E>(machine: Machine<S, E>, from: S, answer?: E): S {
  let s = from
  for (let i = 0; i < 100; i++) {
    const e = machine.next(s) ?? answer
    const out = e === undefined ? null : machine.step(s, e)
    if (!out) return s
    s = out.state
  }
  throw new Error('never ends')
}
