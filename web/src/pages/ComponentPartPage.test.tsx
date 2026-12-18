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

test('a practice panel replaces the lab: safe external links, no steps', async () => {
  const { container } = render(
    <PartView
      part="lab"
      component={spark}
      bundle={{
        lessons: [],
        practice: {
          body: 'Open a free workspace and try the steps of this section.',
          links: [
            {
              title: 'Databricks Free Edition',
              url: 'https://www.databricks.com/learn/free-edition',
            },
          ],
        },
      }}
      missing="x"
    />,
  )
  const link = screen.getByRole('link', { name: /Databricks Free Edition/ })
  expect(link).toHaveAttribute('href', 'https://www.databricks.com/learn/free-edition')
  expect(link).toHaveAttribute('target', '_blank')
  expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  expect(screen.queryByText('x')).not.toBeInTheDocument()
  expect(await seriousViolations(container)).toEqual([])
})
