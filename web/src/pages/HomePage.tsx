import { Link } from 'react-router'

import { PageTitle } from '../components/PageTitle'
import { componentsOf, syllabi } from '../content/syllabus'

export function HomePage() {
  return (
    <>
      <PageTitle>Learn data engineering and DataOps</PageTitle>
      <h1 className="page__title">Learn how data systems work inside</h1>
      <p className="page__lead">
        Short lessons with a visual of what happens behind the scenes, questions that make you
        think, and self-labs you run on your own machine. No account needed: your progress stays in
        this browser.
      </p>
      <div className="cards">
        {syllabi.map((s) => {
          const list = componentsOf(s.id)
          const lessons = list.reduce((sum, c) => sum + c.lessonCount, 0)
          return (
            <Link key={s.id} className="card" to={s.path}>
              <h2 className="card__title">{s.title}</h2>
              <p>{s.summary}</p>
              <p className="card__meta">
                {list.length} components · {lessons} lessons
              </p>
            </Link>
          )
        })}
      </div>
    </>
  )
}
