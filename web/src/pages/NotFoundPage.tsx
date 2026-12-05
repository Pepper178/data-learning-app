import { Link } from 'react-router'

export function NotFoundPage() {
  return (
    <>
      <h1 className="page__title">Page not found</h1>
      <p className="page__lead">
        There is nothing at this address. It may have moved, or the link may be mistyped.
      </p>
      <p>
        <Link className="btn btn--solid" to="/">
          Go to the start page
        </Link>
      </p>
    </>
  )
}
