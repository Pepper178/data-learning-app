import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'

import { contentCatalog } from './content/catalog'
import { ProgressContext } from './progress/context'
import { createLocalProgress } from './progress/store'
import { routes } from './routes'
import './styles/app.css'

const router = createBrowserRouter(routes)
const progress = createLocalProgress(contentCatalog)

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element')

createRoot(root).render(
  <StrictMode>
    <ProgressContext value={progress}>
      <RouterProvider router={router} />
    </ProgressContext>
  </StrictMode>,
)
