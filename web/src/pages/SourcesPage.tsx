import {
  componentsOf,
  DBX_DISCLAIMER,
  DBX_EXAM_GUIDE,
  syllabi,
  type SyllabusInfo,
} from '../content/syllabus'

export function SourcesPage() {
  return (
    <>
      <h1 className="page__title">Sources</h1>
      <p className="page__lead">
        Every lesson is written in our own words and checked against one free source per component,
        plus the official docs for the tool version it uses. Each source links to its official page.
      </p>
      {syllabi.map((s) => (
        <SyllabusSources key={s.id} syllabus={s} />
      ))}
    </>
  )
}

function SyllabusSources({ syllabus }: { syllabus: SyllabusInfo }) {
  const headingId = `sources-${syllabus.id}`
  return (
    <section className="sources" aria-labelledby={headingId}>
      <h2 id={headingId} className="sources__title">
        {syllabus.title}
      </h2>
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
            {componentsOf(syllabus.id)
              .flatMap((c) =>
                [c.source, ...(c.docs ? [c.docs] : [])].map((source) => ({ c, source })),
              )
              .map(({ c, source }) => (
                <tr key={`${c.id} ${source.id}`}>
                  <td>{c.title}</td>
                  <td>
                    <a href={source.url} rel="noopener noreferrer" target="_blank">
                      {source.title}
                      <span className="visually-hidden"> (opens in a new tab)</span>
                    </a>
                  </td>
                  <td>{source.edition}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {syllabus.id === 'dbx' && (
        <p className="disclaimer">
          The scope of this section follows the{' '}
          <a href={DBX_EXAM_GUIDE.url} rel="noopener noreferrer" target="_blank">
            Databricks Certified Data Engineer Associate exam guide
            <span className="visually-hidden"> (opens in a new tab)</span>
          </a>{' '}
          (updated {DBX_EXAM_GUIDE.updated}); every fact is checked against the Databricks
          documentation. {DBX_DISCLAIMER}
        </p>
      )}
    </section>
  )
}
