import { Suspense, use } from 'react'
import { Link, useSearchParams } from 'react-router'

import { Markdown } from '../../components/Markdown'
import { componentBundle } from '../../content/bundle'
import { contentIndex } from 'virtual:content'
import type { Question as QuestionData } from '../../content/schema'
import { finalBundle } from '../../final/bundle'
import { Cards } from '../../player/Cards'
import { LabSteps } from '../../player/LabSteps'
import { Question } from '../../player/Question'

/**
 * Development only: every piece of a component's written content (lesson steps, every
 * question with its hint and every explanation, recap cards, exam, bank, lab and cheat
 * sheet) rendered by the real components, so e2e/content-render.spec.ts can check at
 * 360 px, in light and dark mode, that nothing shows raw Markdown or overflows.
 * /dev/content lists the components; /dev/content?c=<componentId> renders one.
 */
export default function ContentPage() {
  const [params] = useSearchParams()
  const id = params.get('c')
  if (!id) {
    return (
      <div className="wrap">
        <h1>Content</h1>
        <ul data-testid="content-components">
          {contentIndex.map((c) => (
            <li key={c.id}>
              <Link to={`/dev/content?c=${c.id}`} data-component={c.id}>
                {c.title}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    )
  }
  return (
    <div className="wrap">
      <Suspense fallback={<p>Loading…</p>}>
        <ComponentContent id={id} />
      </Suspense>
    </div>
  )
}

/** Opens already checked with the right answer, so every explanation is on screen. */
function Revealed({ question, label }: { question: QuestionData; label: string }) {
  const right = question.options.flatMap((o, i) => (o.correct ? [i] : []))
  return (
    <>
      <Question question={question} label={label} previous={right} shuffle={false} />
      <p className="q__hint">
        <Markdown inline>{question.hint}</Markdown>
      </p>
    </>
  )
}

function ComponentContent({ id }: { id: string }) {
  const entry = contentIndex.find((c) => c.id === id)
  const load = componentBundle(id)
  if (!entry || !load) return <p>Unknown component {id}</p>
  const bundle = use(load)
  const final = use(finalBundle(entry.syllabus))
  const bank = final.questions.filter((q) => q.componentId === id)
  const caseKeys = new Set(bank.flatMap((q) => q.caseKey ?? []))

  return (
    <article data-testid="content-ready">
      <h1>{entry.title}</h1>
      {bundle.lessons.map((lesson) => (
        <section key={lesson.id} aria-label={lesson.id}>
          <h2>{lesson.title}</h2>
          {lesson.steps.map((step, s) => (
            <div key={s} className="step">
              {'title' in step && step.title && <h3>{step.title}</h3>}
              {'body' in step && step.body && (
                <div className="prose">
                  <Markdown>{step.body}</Markdown>
                </div>
              )}
              {step.part === 'learn' && step.check && (
                <Revealed question={step.check} label="Quick check" />
              )}
              {step.part === 'check' &&
                step.questions.map((q, i) => (
                  <Revealed key={i} question={q} label={`Level ${q.level}`} />
                ))}
              {step.part === 'recap' && <Cards cards={step.cards} />}
            </div>
          ))}
        </section>
      ))}
      {bundle.exam && (
        <section aria-label="exam">
          <h2>Exam</h2>
          {bundle.exam.questions.map((q, i) => (
            <Revealed key={i} question={q} label={`Exam level ${q.level}`} />
          ))}
        </section>
      )}
      {bank.length > 0 && (
        <section aria-label="bank">
          <h2>Bank</h2>
          {[...caseKeys].map((key) => {
            const kase = final.cases[key]
            return kase ? (
              <div key={key} className="prose">
                <h3>{kase.title}</h3>
                <Markdown>{kase.body}</Markdown>
              </div>
            ) : null
          })}
          {bank.map((q) => (
            <Revealed key={q.id} question={q.question} label={`Bank level ${q.level}`} />
          ))}
        </section>
      )}
      {bundle.lab && (
        <section aria-label="lab">
          <h2>Lab</h2>
          <LabSteps lab={bundle.lab} />
        </section>
      )}
      {bundle.cheatsheet && (
        <section aria-label="cheatsheet">
          <h2>Cheat sheet</h2>
          <Cards cards={bundle.cheatsheet.cards} />
        </section>
      )}
    </article>
  )
}
