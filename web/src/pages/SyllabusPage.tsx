import { Link } from 'react-router'

import { MasteryRing } from '../components/MasteryRing'
import { PageTitle } from '../components/PageTitle'
import { componentsOf, getSyllabus, lessonsOf, type SyllabusId } from '../content/syllabus'

export function SyllabusPage({ syllabus }: { syllabus: SyllabusId }) {
  const info = getSyllabus(syllabus)
  const list = componentsOf(syllabus)
  const first = list[0]
  const firstLesson = first ? lessonsOf(first)[0] : undefined

  return (
    <>
      <PageTitle>{info.title}</PageTitle>
      <h1 className="page__title">{info.title}</h1>
      <p className="page__lead">{info.summary}</p>

      {first && firstLesson && (
        <section className="continue" aria-labelledby="continue-title">
          <div>
            <p className="continue__label">Start here</p>
            <h2 id="continue-title" className="continue__title">
              {first.code} {first.title}
            </h2>
            <p className="muted">
              {firstLesson.title} of {first.lessonCount}
            </p>
          </div>
          <Link className="btn btn--solid" to={`/c/${first.id}`}>
            Continue
          </Link>
        </section>
      )}

      <h2 className="visually-hidden">Components in order</h2>
      <ol className="path">
        {list.map((c) => (
          <li key={c.id} className="path__item">
            <Link className="path__node" to={`/c/${c.id}`}>
              <span className="path__ring">
                <MasteryRing percent={0} size={52} decorative />
              </span>
              <span className="path__text">
                <span className="path__code">{c.code}</span>
                <span className="path__title">{c.title}</span>
                <span className="path__meta">
                  {c.lessonCount} lessons<span className="visually-hidden">, 0% mastered</span>
                </span>
              </span>
              <span className="tag">Planned</span>
            </Link>
          </li>
        ))}
      </ol>
    </>
  )
}
