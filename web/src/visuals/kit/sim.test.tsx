import { useState } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { seriousViolations } from '../../test/axe'
import { Inspector } from './Inspector'
import { MiniSim } from './MiniSim'
import { Predict } from './Predict'
import { Place, Scene, Token } from './Scene'
import { run, send, startAt, stateOf, type Machine } from './sim'
import { SimActions, SimPlayer } from './SimControls'
import { useSim } from './useSim'

interface Box {
  at: 'memory' | 'disk'
  guess?: string | null
  done?: boolean
}
type Ev = { type: 'write' } | { type: 'guess'; value: string | null } | { type: 'finish' }

const machine: Machine<Box, Ev> = {
  initial: { at: 'memory' },
  intro: 'Nothing yet.',
  step: (s, e) => {
    if (e.type === 'write')
      return s.at === 'disk' ? null : { state: { ...s, at: 'disk' }, note: 'Written.' }
    if (s.at !== 'disk') return null
    if (e.type === 'guess')
      return s.guess === undefined ? { state: { ...s, guess: e.value }, note: 'Guessed.' } : null
    return s.done || s.guess === undefined
      ? null
      : { state: { ...s, done: true }, note: 'Finished.' }
  },
  next: (s) => {
    if (s.at === 'memory') return { type: 'write' }
    return s.guess === undefined || s.done ? null : { type: 'finish' }
  },
}

function Demo({ still = false }: { still?: boolean }) {
  const sim = useSim(machine, 100)
  const s = sim.state
  return (
    <>
      <SimActions sim={sim} label="You" actions={[{ label: 'Write', event: { type: 'write' } }]} />
      <Scene still={still}>
        {(['memory', 'disk'] as const).map((p) => (
          <Place key={p} name={p}>
            {s.at === p && <Token id="page">page 7</Token>}
          </Place>
        ))}
      </Scene>
      {s.at === 'disk' && (
        <Predict
          question="where is it?"
          options={['disk', 'memory']}
          answer="disk"
          prediction={s.guess}
          onPredict={(value) => sim.send({ type: 'guess', value })}
          revealed={s.done === true}
          why="It was written."
        />
      )}
      <Inspector
        label="State"
        facts={[{ name: 'page', value: s.at }]}
        before={sim.before && [{ name: 'page', value: sim.before.at }]}
      />
      <SimPlayer sim={sim} />
    </>
  )
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const button = (name: string) => screen.getByRole('button', { name })

describe('sim core', () => {
  test('an impossible event leaves the history as it is', () => {
    const history = run(machine, [{ type: 'write' }])
    expect(send(machine, history, { type: 'write' })).toBe(history)
    expect(stateOf(machine, history).at).toBe('disk')
    expect(stateOf(machine, []).at).toBe('memory')
  })

  test('run names the event that is not possible', () => {
    expect(() => run(machine, [{ type: 'finish' }])).toThrow(/Event 0 is not possible/)
  })
})

test('a state is said in words on places and tokens, and idle adds nothing', () => {
  render(
    <Scene still>
      <Place name="worker" kind="process" state="failed" word="killed">
        <Token id="a" state="waiting">
          load
        </Token>
        <Token id="b">report</Token>
      </Place>
    </Scene>,
  )
  expect(screen.getByRole('region', { name: 'worker' })).toHaveClass('is-failed', 'box--process')
  expect(screen.getByRole('heading')).toHaveTextContent('worker ✕ killed')
  expect(screen.getByText('load').closest('[data-token]')).toHaveTextContent('load … waiting')
  expect(screen.getByText('report').textContent?.trim()).toBe('report')
})

const late = startAt(machine, [{ type: 'write' }], 'Already on disk.')

function Mini() {
  const sim = useSim(late)
  return (
    <>
      <p>at {sim.state.at}</p>
      <MiniSim
        sim={sim}
        label="You"
        actions={[
          { label: 'Write', event: { type: 'write' } },
          { label: 'Guess', event: { type: 'guess', value: null } },
        ]}
      />
    </>
  )
}

test('a view starts at its moment, offers only its actions, and Reset returns there', () => {
  render(<Mini />)
  expect(screen.getByText('at disk')).toBeInTheDocument()
  expect(screen.getByText('Already on disk.')).toBeInTheDocument()
  expect(button('Write')).toHaveAttribute('aria-disabled', 'true')
  fireEvent.click(button('Guess'))
  expect(screen.getByText('Guessed.')).toBeInTheDocument()
  fireEvent.click(button('Reset'))
  expect(screen.getByText('Already on disk.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Forward' })).toBeNull()
})

describe('sim in a visual', () => {
  test('forward stops at the prediction, then reveals; Back undoes each event', async () => {
    const { container } = render(<Demo />)
    expect(screen.getByText('Nothing yet.')).toBeInTheDocument()
    fireEvent.click(button('Forward'))
    expect(button('Write')).toHaveAttribute('aria-disabled', 'true')
    expect(button('Forward')).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByText('(was memory)')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])

    fireEvent.click(button('Lock in'))
    expect(button('Lock in')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'memory' }))
    fireEvent.click(button('Lock in'))
    expect(screen.getByRole('status')).toHaveTextContent('Your prediction: memory.')
    fireEvent.click(button('Forward'))
    expect(screen.getByRole('status')).toHaveTextContent(
      'You said: memory. Result: disk. It was written.',
    )
    fireEvent.click(button('Back'))
    fireEvent.click(button('Back'))
    expect(button('Lock in')).toBeInTheDocument()
    fireEvent.click(button('Reset'))
    expect(screen.getByText('Nothing yet.')).toBeInTheDocument()
  })

  test('an unavailable button keeps keyboard focus', async () => {
    const user = userEvent.setup()
    render(<Demo />)
    await user.click(button('Write'))
    expect(button('Write')).toHaveFocus()
  })

  test('Play waits for the prediction', () => {
    vi.useFakeTimers()
    render(<Demo />)
    act(() => button('Play').click())
    act(() => void vi.advanceTimersByTime(500))
    expect(screen.getByText('Step 1')).toBeInTheDocument()
    expect(button('Play')).toHaveAttribute('aria-pressed', 'false')
  })

  test('a moved token is outlined, and slides only when motion is allowed', async () => {
    const user = userEvent.setup()
    const animate = vi.fn()
    Object.defineProperty(HTMLElement.prototype, 'animate', { value: animate, configurable: true })
    try {
      const { unmount } = render(<Demo still />)
      await user.click(button('Write'))
      expect(screen.getByText('page 7').closest('[data-token]')).toHaveAttribute('data-moved')
      expect(animate).not.toHaveBeenCalled()
      unmount()
      render(<Demo />)
      expect(screen.getByText('page 7').closest('[data-token]')).not.toHaveAttribute('data-moved')
      await user.click(button('Write'))
      expect(animate).toHaveBeenCalledTimes(1)
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, 'animate')
    }
  })
})

test('answering a prediction keeps keyboard focus in the visual', async () => {
  const user = userEvent.setup()
  function Asked() {
    const [prediction, setPrediction] = useState<string | null | undefined>(undefined)
    return (
      <Predict
        question="what is left?"
        options={['one', 'two']}
        answer="one"
        prediction={prediction}
        onPredict={setPrediction}
        revealed={false}
        why=""
      />
    )
  }
  render(<Asked />)
  await user.click(screen.getByRole('button', { name: 'Skip' }))
  expect(screen.getByRole('status')).toHaveFocus()
})
