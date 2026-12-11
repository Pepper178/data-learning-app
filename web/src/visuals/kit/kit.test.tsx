import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { CodePanel } from './CodePanel'
import { Choice, Slider, Toggle } from './controls'
import { StepPlayer } from './StepPlayer'

const CAPTIONS = ['zero', 'one', 'two'] as const

function Player() {
  const [step, setStep] = useState(0)
  return <StepPlayer captions={CAPTIONS} step={step} onStep={setStep} interval={100} />
}

afterEach(() => vi.useRealTimers())

describe('StepPlayer', () => {
  test('Forward, Back and Reset move one step and announce the caption', async () => {
    const user = userEvent.setup()
    render(<Player />)
    expect(screen.getByText(/Step 0 of 2/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Forward' }))
    await user.click(screen.getByRole('button', { name: 'Forward' }))
    expect(screen.getByText('two')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Forward' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByText('one')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reset' }))
    expect(screen.getByText('zero')).toBeInTheDocument()
  })

  test('Play advances to the last step and stops', () => {
    vi.useFakeTimers()
    render(<Player />)
    const play = screen.getByRole('button', { name: 'Play' })
    act(() => play.click())
    expect(play).toHaveAttribute('aria-pressed', 'true')
    act(() => void vi.advanceTimersByTime(100))
    expect(screen.getByText('one')).toBeInTheDocument()
    act(() => void vi.advanceTimersByTime(100))
    expect(screen.getByText('two')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Play' })).toHaveAttribute('aria-pressed', 'false')
  })
})

describe('controls', () => {
  // jsdom does not move range inputs on arrow keys; the e2e test covers the keyboard.
  test('Slider reports its value as text', () => {
    function S() {
      const [v, setV] = useState(5)
      return (
        <Slider label="Size" min={1} max={9} value={v} onChange={setV} format={(n) => `${n}%`} />
      )
    }
    render(<S />)
    const slider = screen.getByRole('slider', { name: 'Size' })
    expect(slider).toHaveAttribute('aria-valuetext', '5%')
    fireEvent.change(slider, { target: { value: '6' } })
    expect(slider).toHaveAttribute('aria-valuetext', '6%')
  })

  test('Toggle flips aria-pressed', async () => {
    const user = userEvent.setup()
    function T() {
      const [on, setOn] = useState(false)
      return <Toggle label="AQE" pressed={on} onChange={setOn} />
    }
    render(<T />)
    const button = screen.getByRole('button', { name: 'AQE' })
    await user.click(button)
    expect(button).toHaveAttribute('aria-pressed', 'true')
  })

  test('Choice is a radio group', async () => {
    const user = userEvent.setup()
    function C() {
      const [v, setV] = useState<'a' | 'b'>('a')
      return (
        <Choice
          label="Order"
          options={[
            { value: 'a', label: 'A' },
            { value: 'b', label: 'B' },
          ]}
          value={v}
          onChange={setV}
        />
      )
    }
    render(<C />)
    await user.click(screen.getByRole('radio', { name: 'B' }))
    expect(screen.getByRole('radio', { name: 'B' })).toBeChecked()
  })
})

describe('CodePanel', () => {
  test('marks the current line with a marker, bold text and a note', () => {
    const { container } = render(
      <CodePanel label="compose.yml" lines={['services:', '  api:', '    image: x']} current={1} />,
    )
    expect(screen.getByText('compose.yml')).toBeInTheDocument()
    const current = container.querySelectorAll('.is-current')
    expect(current).toHaveLength(1)
    expect(current[0]).toHaveTextContent(/▶\s*api: \(current line\)/)
    expect(current[0]?.querySelector('strong')).toHaveTextContent('api:')
    expect(container.querySelector('code')?.textContent).toContain('services:')
  })

  test('takes several current lines, or none', () => {
    const { container, rerender } = render(
      <CodePanel label="x" lines={['a', 'b', 'c']} current={[0, 2]} />,
    )
    expect(container.querySelectorAll('.is-current')).toHaveLength(2)
    rerender(<CodePanel label="x" lines={['a', 'b', 'c']} />)
    expect(container.querySelectorAll('.is-current')).toHaveLength(0)
  })
})
