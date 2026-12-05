import type { RouteObject } from 'react-router'

import { Layout } from './components/Layout'
import { ComponentPage } from './pages/ComponentPage'
import { ComponentPartPage } from './pages/ComponentPartPage'
import { HomePage } from './pages/HomePage'
import { LessonPage } from './pages/LessonPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { PlaceholderPage } from './pages/PlaceholderPage'
import { SourcesPage } from './pages/SourcesPage'
import { SyllabusPage } from './pages/SyllabusPage'

// A gallery of every visual, for development only. The DEV constant is false in a
// production build, so the page and its chunk are left out of dist/.
const devRoutes: RouteObject[] = import.meta.env.DEV
  ? [
      {
        path: '/dev/visuals',
        lazy: async () => ({ Component: (await import('./pages/dev/VisualsPage')).default }),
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
      { path: '/de', element: <SyllabusPage syllabus="de" /> },
      { path: '/ops', element: <SyllabusPage syllabus="ops" /> },
      { path: '/c/:componentId', element: <ComponentPage /> },
      { path: '/c/:componentId/exam', element: <ComponentPartPage part="exam" /> },
      { path: '/c/:componentId/lab', element: <ComponentPartPage part="lab" /> },
      { path: '/c/:componentId/cheatsheet', element: <ComponentPartPage part="cheatsheet" /> },
      // Lesson ids contain a slash (de1-postgres/03-mvcc), so the lesson route is a splat.
      { path: '/l/*', element: <LessonPage /> },
      {
        path: '/review',
        element: (
          <PlaceholderPage
            title="Review"
            message="Questions you missed come back here at the right time. Nothing is due yet."
          />
        ),
      },
      {
        path: '/account',
        element: (
          <PlaceholderPage
            title="Account"
            message="Sign-in is coming soon. Until then your progress is saved in this browser only."
          />
        ),
      },
      {
        path: '/privacy',
        element: <PlaceholderPage title="Privacy" message="The privacy notice is being written." />,
      },
      {
        path: '/terms',
        element: <PlaceholderPage title="Terms" message="The terms of use are being written." />,
      },
      { path: '/sources', element: <SourcesPage /> },
      ...devRoutes,
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]
