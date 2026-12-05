import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { ProgressContext } from '../progress/context'
import { seriousViolations } from '../test/axe'
import { exam } from '../test/fixtures'
import { spyProgress } from '../test/progress'
import { Exam } from './Exam'

function renderExam() {
  const progress = spyProgress()
  const view = render(
    <ProgressContext value={progress}>
      <Exam componentId="de6-spark" exam={exam} />
    </ProgressContext>,
  )
  return { progress, ...view }
}

async function answer(level: number, n: number) {
  await userEvent.click(screen.getByLabelText(`Right ${level}.${n}`))
  const fieldset = screen.getByLabelText(`Right ${level}.${n}`).closest('section')
  const check = fieldset?.querySelector('button')
  if (!check) throw new Error('no Check button')
  await userEvent.click(check)
}

const levelHeading = (level: number) =>
  screen.getByRole('heading', { level: 2, name: new RegExp(`^Level ${level}`) })

test('level 2 is locked until every level 1 question is answered', async () => {
  renderExam()
  expect(screen.getByText('Right 1.1')).toBeInTheDocument()
  expect(levelHeading(2)).toHaveTextContent('Locked')
  expect(screen.queryByText('Right 2.1')).toBeNull()

  await answer(1, 1)
  await answer(1, 2)
  expect(screen.queryByText('Right 2.1')).toBeNull()

  await answer(1, 3)
  expect(levelHeading(2)).not.toHaveTextContent('Locked')
  expect(screen.getByText('Right 2.1')).toBeInTheDocument()
  expect(screen.queryByText('Right 3.1')).toBeNull()
})

test('a wrong answer still counts as answered for unlocking', async () => {
  renderExam()
  for (const n of [1, 2, 3]) {
    await userEvent.click(screen.getByLabelText(`Wrong 1.${n}`))
    const check = screen.getByLabelText(`Wrong 1.${n}`).closest('section')?.querySelector('button')
    if (check) await userEvent.click(check)
  }
  expect(screen.getByText('Right 2.1')).toBeInTheDocument()
})

test('"Already know this?" unlocks levels 4–5 but not 2–3', async () => {
  renderExam()
  await userEvent.click(
    screen.getByRole('button', { name: 'Already know this? Unlock levels 4–5' }),
  )
  expect(screen.getByText('Right 4.1')).toBeInTheDocument()
  expect(screen.getByText('Right 5.3')).toBeInTheDocument()
  expect(screen.queryByText('Right 2.1')).toBeNull()
  expect(screen.queryByRole('button', { name: /Unlock levels 4–5/ })).toBeNull()
})

test('answers and the attempt go to progress; the score summary updates', async () => {
  const { progress } = renderExam()
  await answer(1, 1)
  await userEvent.click(screen.getByLabelText('Wrong 1.2'))
  const check = screen.getByLabelText('Wrong 1.2').closest('section')?.querySelector('button')
  if (check) await userEvent.click(check)

  expect(progress.recordAnswer).toHaveBeenCalledTimes(2)
  expect(progress.recordAnswer).toHaveBeenCalledWith(
    expect.objectContaining({ questionId: 'de6-spark/exam#q0', source: 'exam', correct: true }),
  )
  expect(screen.getByText('1 of 2 answered correctly (15 questions in total).')).toBeInTheDocument()

  await userEvent.click(screen.getByRole('button', { name: 'Finish exam' }))
  expect(progress.recordExamAttempt).toHaveBeenCalledWith(
    expect.objectContaining({ componentId: 'de6-spark', answered: 2, correct: 1, total: 15 }),
  )
})

test('no serious axe violations', async () => {
  const { container } = renderExam()
  expect(await seriousViolations(container)).toEqual([])
})
