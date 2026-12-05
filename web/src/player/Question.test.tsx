import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { question } from '../test/fixtures'
import { seriousViolations } from '../test/axe'
import { Question } from './Question'
import { optionOrder } from './shuffle'

const single = question(1, 1)
const multi = question(2, 1, 'multi')

test('Check with no answer shows an inline error and reports nothing', async () => {
  const onChecked = vi.fn()
  render(<Question question={single} label="Quick check" onChecked={onChecked} />)
  await userEvent.click(screen.getByRole('button', { name: 'Check' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Select an option first.')
  expect(onChecked).not.toHaveBeenCalled()
})

test('a right answer shows every option with Right/Wrong and its why', async () => {
  const onChecked = vi.fn()
  render(<Question question={single} label="Quick check" onChecked={onChecked} />)
  await userEvent.click(screen.getByLabelText('Right 1.1'))
  await userEvent.click(screen.getByRole('button', { name: 'Check' }))
  expect(onChecked).toHaveBeenCalledWith({ answer: [0], correct: true })
  expect(screen.getByText(/^Correct\./)).toBeInTheDocument()
  for (const o of single.options) expect(screen.getByText(o.why)).toBeInTheDocument()
  expect(screen.getAllByText(/^Right/, { selector: 'strong' })).toHaveLength(1)
  expect(screen.getAllByText(/^Wrong/, { selector: 'strong' })).toHaveLength(2)
})

test('a wrong answer also shows every explanation and marks the pick', async () => {
  const onChecked = vi.fn()
  render(<Question question={single} label="Quick check" onChecked={onChecked} />)
  await userEvent.click(screen.getByLabelText('Wrong 1.1'))
  await userEvent.click(screen.getByRole('button', { name: 'Check' }))
  expect(onChecked).toHaveBeenCalledWith({ answer: [2], correct: false })
  expect(screen.getByText(/^Not quite\./)).toBeInTheDocument()
  for (const o of single.options) expect(screen.getByText(o.why)).toBeInTheDocument()
  expect(screen.getByText('Wrong · your answer.')).toBeInTheDocument()
})

test('multi questions say "Select all that apply" and need every right option', async () => {
  const onChecked = vi.fn()
  render(<Question question={multi} label="Quick check" onChecked={onChecked} />)
  expect(screen.getByText('Select all that apply')).toBeInTheDocument()
  expect(screen.getAllByRole('checkbox')).toHaveLength(3)
  await userEvent.click(screen.getByLabelText('Right 2.1'))
  await userEvent.click(screen.getByRole('button', { name: 'Check' }))
  expect(onChecked).toHaveBeenLastCalledWith({ answer: [0], correct: false })
})

test('the hint button reveals the hint', async () => {
  render(<Question question={single} label="Quick check" />)
  const hint = screen.getByRole('button', { name: 'Hint' })
  expect(hint).toHaveAttribute('aria-expanded', 'false')
  await userEvent.click(hint)
  expect(hint).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByText(single.hint)).toBeVisible()
})

test('keyboard: arrows move, Space selects, Enter checks (checkboxes)', async () => {
  const onChecked = vi.fn()
  render(<Question question={multi} label="Quick check" onChecked={onChecked} shuffle={false} />)
  const boxes = screen.getAllByRole('checkbox')
  boxes[0]?.focus()
  await userEvent.keyboard(' ')
  await userEvent.keyboard('{ArrowDown}')
  expect(boxes[1]).toHaveFocus()
  await userEvent.keyboard(' ')
  await userEvent.keyboard('{Enter}')
  expect(onChecked).toHaveBeenCalledWith({ answer: [0, 1], correct: true })
})

test('keyboard: Enter on a radio checks the answer', async () => {
  const onChecked = vi.fn()
  render(<Question question={single} label="Quick check" onChecked={onChecked} shuffle={false} />)
  screen.getAllByRole('radio')[0]?.focus()
  await userEvent.keyboard(' ')
  await userEvent.keyboard('{Enter}')
  expect(onChecked).toHaveBeenCalledWith({ answer: [0], correct: true })
})

test('Try again clears the answer', async () => {
  render(<Question question={single} label="Quick check" />)
  await userEvent.click(screen.getByLabelText('Wrong 1.1'))
  await userEvent.click(screen.getByRole('button', { name: 'Check' }))
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(screen.getByLabelText('Wrong 1.1')).not.toBeChecked()
  expect(screen.queryByText(single.options[0]?.why ?? '')).toBeNull()
})

test('no serious axe violations before and after checking', async () => {
  const { container } = render(<Question question={multi} label="Quick check" />)
  expect(await seriousViolations(container)).toEqual([])
  const group = within(container)
  await userEvent.click(group.getByLabelText('Right 2.1'))
  await userEvent.click(group.getByRole('button', { name: 'Check' }))
  expect(await seriousViolations(container)).toEqual([])
})

test('a saved answer opens the question already checked, and can be tried again', async () => {
  const onChecked = vi.fn()
  render(
    <Question
      question={single}
      label="Quick check"
      onChecked={onChecked}
      previous={[0]}
      shuffle={false}
    />,
  )
  expect(screen.getAllByRole('radio')[0]).toBeChecked()
  expect(screen.getByText(/your answer/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Check' })).toBeNull()
  expect(onChecked).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(screen.getAllByRole('radio')[0]).not.toBeChecked()
})

test('a saved answer that arrives later is shown, unless the learner started answering', async () => {
  const { rerender } = render(<Question question={single} label="Q" shuffle={false} />)
  expect(screen.getByRole('button', { name: 'Check' })).toBeInTheDocument()
  rerender(<Question question={single} label="Q" previous={[1]} shuffle={false} />)
  expect(screen.getAllByRole('radio')[1]).toBeChecked()
  expect(screen.queryByRole('button', { name: 'Check' })).toBeNull()

  const second = render(<Question question={single} label="R" shuffle={false} />)
  const radios = within(second.container).getAllByRole('radio')
  await userEvent.click(radios[2] as HTMLElement)
  second.rerender(<Question question={single} label="R" previous={[1]} shuffle={false} />)
  expect(within(second.container).getAllByRole('radio')[2]).toBeChecked()
  expect(within(second.container).getByRole('button', { name: 'Check' })).toBeInTheDocument()
})

test('options are shuffled, and the recorded answer keeps the original option index', async () => {
  const onChecked = vi.fn()
  const random = vi.spyOn(Math, 'random').mockReturnValue(0)
  render(<Question question={single} label="Q" onChecked={onChecked} />)
  random.mockRestore()
  // With random() = 0 the order becomes [1, 2, 0]: the right option is shown last.
  const labels = screen.getAllByRole('radio').map((r) => r.closest('label')?.textContent)
  expect(labels[2]).toContain('Right 1.1')
  expect(labels[0]).not.toContain('Right 1.1')
  await userEvent.click(screen.getByLabelText('Right 1.1'))
  await userEvent.click(screen.getByRole('button', { name: 'Check' }))
  expect(onChecked).toHaveBeenCalledWith({ answer: [0], correct: true })
})

test('optionOrder is a permutation and spreads the first option over every position', () => {
  const positions = new Set<number>()
  for (let k = 0; k < 200; k++) {
    const order = optionOrder(4, true)
    expect([...order].sort()).toEqual([0, 1, 2, 3])
    positions.add(order.indexOf(0))
  }
  expect(positions).toEqual(new Set([0, 1, 2, 3]))
  expect(optionOrder(4, false)).toEqual([0, 1, 2, 3])
})
