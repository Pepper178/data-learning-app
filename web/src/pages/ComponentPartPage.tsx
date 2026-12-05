import { Link, useParams } from 'react-router'

import { PageTitle } from '../components/PageTitle'
import { findComponent } from '../content/syllabus'
import { NotFoundPage } from './NotFoundPage'

const PARTS = {
  exam: { title: 'Exam', message: 'The component exam is being written.' },
  lab: { title: 'Self-lab', message: 'The self-lab is being written.' },
  cheatsheet: { title: 'Cheat sheet', message: 'The cheat sheet is being written.' },
} as const

export type ComponentPart = keyof typeof PARTS

export function ComponentPartPage({ part }: { part: ComponentPart }) {
  const { componentId } = useParams()
  const component = findComponent(componentId)
  if (!component) return <NotFoundPage />
  const { title, message } = PARTS[part]

  return (
    <>
      <PageTitle>{`${title} · ${component.code} ${component.title}`}</PageTitle>
      <Link className="crumb" to={`/c/${component.id}`}>
        {component.code} {component.title}
      </Link>
      <h1 className="page__title">{title}</h1>
      <p className="page__lead">{message}</p>
    </>
  )
}
