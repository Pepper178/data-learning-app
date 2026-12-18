import { Link, NavLink } from 'react-router'

import { useAuth } from '../auth/context'
import { PRODUCT_NAME } from '../config'
import { syllabi } from '../content/syllabus'
import { useDueQuestions } from '../progress/hooks'
import { useTheme } from '../theme'

export function AppBar() {
  const { theme, toggle } = useTheme()
  const reviewDue = useDueQuestions().length
  const { status, signIn } = useAuth()

  return (
    <header className="bar">
      <div className="wrap bar__inner">
        <Link className="bar__brand" to="/">
          {PRODUCT_NAME}
        </Link>
        <nav className="bar__tabs" aria-label="Syllabi">
          {syllabi.map((s) => (
            <NavLink key={s.id} to={s.path} {...(s.short !== s.title && { title: s.title })}>
              {s.short}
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
            className="bar__action bar__action--icon"
            onClick={toggle}
            aria-pressed={theme === 'dark'}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
            <span className="bar__label">Dark mode</span>
          </button>
          {status === 'signed-in' ? (
            <Link className="bar__action" to="/account">
              Account
            </Link>
          ) : (
            <button
              type="button"
              className="bar__action"
              disabled={status === 'checking'}
              onClick={signIn}
            >
              Sign in
            </button>
          )}
        </div>
      </div>
    </header>
  )
}

function MoonIcon() {
  return (
    <svg className="bar__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M20.5 14.3A8.5 8.5 0 0 1 9.7 3.5a8.5 8.5 0 1 0 10.8 10.8Z" />
    </svg>
  )
}

function SunIcon() {
  return (
    <svg className="bar__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" />
    </svg>
  )
}
