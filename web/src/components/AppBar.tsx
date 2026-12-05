import { Link, NavLink } from 'react-router'

import { PRODUCT_NAME } from '../config'
import { syllabi } from '../content/syllabus'
import { useDueQuestions } from '../progress/hooks'
import { useTheme } from '../theme'

export function AppBar() {
  const { theme, toggle } = useTheme()
  const reviewDue = useDueQuestions().length

  return (
    <header className="bar">
      <div className="wrap bar__inner">
        <Link className="bar__brand" to="/">
          {PRODUCT_NAME}
        </Link>
        <nav className="bar__tabs" aria-label="Syllabi">
          {syllabi.map((s) => (
            <NavLink key={s.id} to={s.path}>
              {s.title}
            </NavLink>
          ))}
        </nav>
        <div className="bar__actions">
          <Link className="bar__action" to="/review">
            Review
            <span className={`badge${reviewDue > 0 ? ' badge--due' : ''}`}>
              <span className="visually-hidden">, </span>
              {reviewDue}
              <span className="visually-hidden"> due</span>
            </span>
          </Link>
          <button
            type="button"
            className="bar__action"
            onClick={toggle}
            aria-pressed={theme === 'dark'}
          >
            Dark mode
          </button>
          <button
            type="button"
            className="bar__action"
            disabled
            title="Sign-in is coming soon. Your progress is saved in this browser."
          >
            Sign in
          </button>
        </div>
      </div>
    </header>
  )
}
