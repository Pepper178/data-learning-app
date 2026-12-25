import { screen, within } from '@testing-library/react'

import { send, stateOf, type History, type Machine } from './kit/sim'
import type { Asked, PredictEvent } from './models/predict-once'

export const button = (name: string) => screen.getByRole('button', { name })
export const radio = (name: string) => screen.getByRole('radio', { name })
export const place = (name: string | RegExp) => within(screen.getByRole('region', { name }))
export const readout = (label: string) =>
  screen.getByText(label, { selector: '.readout__label' }).previousElementSibling?.textContent

/**
 * Presses Forward to the end, from the start or a given history, and skips predictions. Returns the history and how many
 * predictions were asked; throws if an answer is not among its options.
 */
export function playThrough<S, E extends object>(
  machine: Machine<Asked<S>, E | PredictEvent>,
  from: History<Asked<S>, E | PredictEvent> = [],
) {
  let history = from
  let asked = 0
  for (let i = 0; i < 40; i++) {
    const { question } = stateOf(machine, history)
    if (question && question.prediction === undefined) {
      asked += 1
      if (!question.options.includes(question.answer)) throw new Error('answer is not an option')
      history = send(machine, history, { type: 'predict', value: null })
    }
    const event = machine.next(stateOf(machine, history))
    if (event === null) return { history, asked, s: stateOf(machine, history).s }
    const after = send(machine, history, event)
    if (after === history) throw new Error(`Forward is stuck at ${JSON.stringify(event)}`)
    history = after
  }
  throw new Error('Forward never ends')
}
