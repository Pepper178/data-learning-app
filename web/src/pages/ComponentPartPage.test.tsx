import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { components } from '../content/syllabus'
import { seriousViolations } from '../test/axe'
import { cheatsheet } from '../test/fixtures'
import { PartView } from './ComponentPartPage'

const spark = components.find((c) => c.id === 'de6-spark')
if (!spark) throw new Error('missing de6-spark')

test('the cheat sheet renders its cards and prints', async () => {
  const print = vi.spyOn(window, 'print').mockImplementation(() => {})
  const { container } = render(
    <PartView
      part="cheatsheet"
      component={spark}
      bundle={{ lessons: [], cheatsheet }}
      missing="x"
    />,
  )
  expect(screen.getByRole('heading', { name: 'Spot it' })).toBeInTheDocument()
  expect(screen.getByText('Salt hot keys')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Print' }))
  expect(print).toHaveBeenCalled()
  expect(await seriousViolations(container)).toEqual([])
})

test.each(['exam', 'lab', 'cheatsheet'] as const)('a missing %s shows the placeholder', (part) => {
  render(
    <PartView part={part} component={spark} bundle={{ lessons: [] }} missing="Being written." />,
  )
  expect(screen.getByText('Being written.')).toBeInTheDocument()
})
