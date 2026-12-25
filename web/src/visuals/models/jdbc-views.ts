// Data for the small views of the lesson on JDBC and REST. Example numbers and names; the page
// loop is the one in the lesson text. Drivers:
// https://docs.databricks.com/aws/en/integrations/jdbc-oss/ and
// https://docs.databricks.com/aws/en/integrations/odbc/.
import type { Machine } from '../kit/sim'

/** Learn step 3: each answer names the next page; the raw answer lands before the next call. */
export const PAGES = [100, 100, 37] as const
export interface PagesState {
  landed: number
  /** The page the loop asks for next; null when an answer had no next link. */
  next: number | null
  calls: number
}
export type PagesEvent = { type: 'get' } | { type: 'limit' }
export const PULL: Machine<PagesState, PagesEvent> = {
  initial: { landed: 0, next: 0, calls: 0 },
  intro:
    'The loop starts with the first URL. Each answer brings some tickets and the link to the next page.',
  step: (s, event) => {
    if (s.next === null) return null
    if (event.type === 'limit')
      return s.landed === 0
        ? null
        : {
            state: { ...s, next: 0, calls: s.calls + 1 },
            note: 'The API answers 429, too many requests, and raise_for_status stops the task. The files stay in the volume, but this loop keeps no place: a rerun starts at the first URL.',
          }
    const last = s.next === PAGES.length - 1
    const again = s.next < s.landed
    return {
      state: {
        landed: Math.max(s.landed, s.next + 1),
        next: last ? null : s.next + 1,
        calls: s.calls + 1,
      },
      note: last
        ? 'This answer has no next link, so url becomes None and the loop ends. The next task can load the files.'
        : `Page ${s.next} is written to the volume as it came${again ? ', over the file of the first try' : ''}. Its next link gives the URL of page ${s.next + 1}.`,
    }
  },
  next: () => null,
}

/** Learn step 4: who starts the connection decides which driver is needed. */
export const DIRECTIONS = {
  oracle: {
    label: 'A notebook reads an Oracle table',
    from: 'Spark on Databricks',
    driver: 'the JDBC driver of Oracle',
    to: 'Oracle',
    note: 'Databricks is the client here. You use the JDBC source of Spark with a driver for Oracle.',
  },
  java: {
    label: 'A Java service asks for sales totals',
    from: 'Java service',
    driver: 'the Databricks JDBC driver',
    to: 'SQL warehouse',
    note: 'Databricks is the server here. The driver is installed where the service runs.',
  },
  files: {
    label: 'A script puts files into a volume',
    from: 'Script on a server',
    driver: 'the Databricks JDBC or ODBC driver',
    to: 'Volume, through a SQL warehouse',
    note: 'The same direction as a query: the script connects to Databricks and sends PUT INTO.',
  },
} as const
export type Direction = keyof typeof DIRECTIONS
