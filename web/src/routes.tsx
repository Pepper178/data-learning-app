import type { RouteObject } from 'react-router'

import { Layout } from './components/Layout'
import { AccountPage } from './pages/AccountPage'
import { ComponentPage } from './pages/ComponentPage'
import { ComponentPartPage } from './pages/ComponentPartPage'
import { HomePage } from './pages/HomePage'
import { LessonPage } from './pages/LessonPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { ReviewPage } from './pages/ReviewPage'
import { PrivacyPage } from './pages/PrivacyPage'
import { SourcesPage } from './pages/SourcesPage'
import { TermsPage } from './pages/TermsPage'
import { SyllabusPage } from './pages/SyllabusPage'
import { SYLLABUS_IDS } from './content/syllabus-ids'

// A gallery of every visual and of all written content, for development only. The DEV constant is false in a
// production build, so the page and its chunk are left out of dist/.
const devRoutes: RouteObject[] = import.meta.env.DEV
  ? [
      {
        path: '/dev/visuals',
        lazy: async () => ({ Component: (await import('./pages/dev/VisualsPage')).default }),
      },
      {
        path: '/dev/content',
        lazy: async () => ({ Component: (await import('./pages/dev/ContentPage')).default }),
      },
    ]
  : []

// Route names are fixed by CLAUDE.md § Names.
export const routes: RouteObject[] = [
  {
    element: <Layout />,
    errorElement: <NotFoundPage />,
    children: [
      { path: '/', element: <HomePage /> },
      ...SYLLABUS_IDS.map((syllabus) => ({
        path: `/${syllabus}`,
        element: <SyllabusPage syllabus={syllabus} />,
      })),
      // Final tests load in their own chunk, with the draw and the results page.
      ...SYLLABUS_IDS.flatMap((syllabus): RouteObject[] => [
        {
          path: `/${syllabus}/final`,
          lazy: async () => {
            const { FinalPage } = await import('./pages/FinalPage')
            return { element: <FinalPage syllabus={syllabus} /> }
          },
        },
        {
          path: `/${syllabus}/final/:attemptId`,
          lazy: async () => {
            const { FinalAttemptPage } = await import('./pages/FinalAttemptPage')
            return { element: <FinalAttemptPage syllabus={syllabus} /> }
          },
        },
      ]),
      { path: '/c/:componentId', element: <ComponentPage /> },
      { path: '/c/:componentId/exam', element: <ComponentPartPage part="exam" /> },
      { path: '/c/:componentId/lab', element: <ComponentPartPage part="lab" /> },
      { path: '/c/:componentId/cheatsheet', element: <ComponentPartPage part="cheatsheet" /> },
      // Lesson ids contain a slash (de1-postgres/03-mvcc), so the lesson route is a splat.
      { path: '/l/*', element: <LessonPage /> },
      { path: '/review', element: <ReviewPage /> },
      { path: '/account', element: <AccountPage /> },
      { path: '/privacy', element: <PrivacyPage /> },
      { path: '/terms', element: <TermsPage /> },
      { path: '/sources', element: <SourcesPage /> },
      ...devRoutes,
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]
