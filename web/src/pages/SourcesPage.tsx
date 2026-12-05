import { PageTitle } from '../components/PageTitle'
import { components } from '../content/syllabus'

export function SourcesPage() {
  return (
    <>
      <PageTitle>Sources</PageTitle>
      <h1 className="page__title">Sources</h1>
      <p className="page__lead">
        Every lesson is written in our own words and checked against one free source per component,
        plus the official docs for the tool version it uses. Each source links to its official page.
      </p>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Component</th>
              <th scope="col">Source</th>
              <th scope="col">Edition</th>
            </tr>
          </thead>
          <tbody>
            {components.map((c) => (
              <tr key={c.id}>
                <td>
                  {c.code} {c.title}
                </td>
                <td>
                  <a href={c.source.url} rel="noopener noreferrer" target="_blank">
                    {c.source.title}
                    <span className="visually-hidden"> (opens in a new tab)</span>
                  </a>
                </td>
                <td>{c.source.edition}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
