import { Link, useParams } from 'react-router'

import { PageTitle } from '../components/PageTitle'
import { findLesson } from '../content/syllabus'
import { NotFoundPage } from './NotFoundPage'

export function LessonPage() {
  const { '*': lessonId } = useParams()
  const found = findLesson(lessonId)
  if (!found) return <NotFoundPage />
  const { component, lesson } = found

  return (
    <>
      <PageTitle>{`${lesson.title} · ${component.code} ${component.title}`}</PageTitle>
      <Link className="crumb" to={`/c/${component.id}`}>
        {component.code} {component.title}
      </Link>
      <h1 className="page__title">{lesson.title}</h1>
      <p className="page__lead">
        {lesson.available
          ? `About ${lesson.minutes} minutes · Checked against ${component.source.title}. The lesson player arrives soon.`
          : 'This lesson is being written.'}
      </p>
    </>
  )
}
