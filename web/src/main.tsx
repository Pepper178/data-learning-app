import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'

import { AuthProvider } from './auth/AuthProvider'
import { handleAuthRedirect } from './auth/oidc'
import { contentCatalog } from './content/catalog'
import { createLocalProgress } from './progress/store'
import { routes } from './routes'
import './styles/app.css'

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element')

// Sign-in redirects come back to /signin-callback (finished here, before routing) and
// silent renewals load /silent-renew in a hidden frame (which renders nothing).
void handleAuthRedirect().then((render) => {
  if (!render) return
  const router = createBrowserRouter(routes)
  const local = createLocalProgress(contentCatalog)
  createRoot(root).render(
    <StrictMode>
      <AuthProvider local={local} catalog={contentCatalog}>
        <RouterProvider router={router} />
      </AuthProvider>
    </StrictMode>,
  )
})
