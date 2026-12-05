import { useState } from 'react'

import { examQuestionId } from '../content/ids'
import type { Exam as ExamData } from '../content/schema'
import { useProgress } from '../progress/context'
import { levelLabel } from './levels'
import { Question, type QuestionResult } from './Question'

const LEVELS = [1, 2, 3, 4, 5] as const
const ADVANCED_FROM = 4

interface ExamProps {
  componentId: string
  exam: ExamData
}

export function Exam({ componentId, exam }: ExamProps) {
  const progress = useProgress()
  // Latest result per question index.
  const [results, setResults] = useState<ReadonlyMap<number, boolean>>(new Map())
  const [advanced, setAdvanced] = useState(false)
  const [finished, setFinished] = useState(false)

  const byLevel = (level: number) =>
    exam.questions.flatMap((q, i) => (q.level === level ? [i] : []))
  const levelDone = (level: number) => byLevel(level).every((i) => results.has(i))
  const unlocked = (level: number): boolean =>
    level === 1 ||
    (advanced && level >= ADVANCED_FROM) ||
    (unlocked(level - 1) && levelDone(level - 1))

  const answered = results.size
  const correct = [...results.values()].filter(Boolean).length
  const total = exam.questions.length

  const onChecked = (i: number, result: QuestionResult) => {
    setResults((prev) => new Map(prev).set(i, result.correct))
    progress.recordAnswer({
      questionId: examQuestionId(componentId, i),
      componentId,
      source: 'exam',
      answer: result.answer,
      correct: result.correct,
      at: new Date().toISOString(),
    })
  }

  const finish = () => {
    progress.recordExamAttempt({
      componentId,
      answered,
      correct,
      total,
      at: new Date().toISOString(),
    })
    setFinished(true)
  }

  return (
    <div className="exam">
      <p className="page__lead">
        {total} questions in five levels, from recall to design trade-offs. A level opens when you
        have answered every question of the level before.
      </p>
      {!unlocked(ADVANCED_FROM) && (
        <p>
          <button type="button" className="btn" onClick={() => setAdvanced(true)}>
            Already know this? Unlock levels 4–5
          </button>
        </p>
      )}

      {LEVELS.map((level) => {
        const open = unlocked(level)
        return (
          <section key={level} className="exam__level" aria-labelledby={`level-${level}`}>
            <h2 id={`level-${level}`} className="section-title">
              {levelLabel(level)}
              {!open && <span className="tag exam__lock">Locked</span>}
            </h2>
            {open ? (
              byLevel(level).map((i) => {
                const q = exam.questions[i]
                return q ? (
                  <Question
                    key={i}
                    question={q}
                    label={levelLabel(level)}
                    onChecked={(r) => onChecked(i, r)}
                  />
                ) : null
              })
            ) : (
              <p className="muted">Answer every level {level - 1} question to unlock this level.</p>
            )}
          </section>
        )
      })}

      <section className="exam__summary" aria-labelledby="exam-summary">
        <h2 id="exam-summary" className="section-title">
          Score
        </h2>
        <p aria-live="polite">
          {answered === 0
            ? 'No answers yet.'
            : `${correct} of ${answered} answered correctly (${total} questions in total).`}
        </p>
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Level</th>
              <th scope="col">Answered</th>
              <th scope="col">Correct</th>
            </tr>
          </thead>
          <tbody>
            {LEVELS.map((level) => {
              const ids = byLevel(level)
              return (
                <tr key={level}>
                  <th scope="row">{levelLabel(level)}</th>
                  <td>
                    {ids.filter((i) => results.has(i)).length} / {ids.length}
                  </td>
                  <td>{ids.filter((i) => results.get(i)).length}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <p>
          <button
            type="button"
            className="btn btn--solid"
            onClick={finish}
            disabled={answered === 0}
          >
            {finished ? 'Saved. Finish again' : 'Finish exam'}
          </button>
        </p>
      </section>
    </div>
  )
}
