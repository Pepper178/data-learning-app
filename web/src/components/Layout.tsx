import { useEffect, useRef } from 'react'
import { Link, Outlet, ScrollRestoration, useLocation } from 'react-router'

import { AppBar } from './AppBar'
import { AccountNotice } from './AccountNotice'
import { StorageNotice } from './StorageNotice'
import { SyncNotice } from './SyncNotice'
import { LESSON_LICENCE_URL, PRODUCT_NAME, REPO_URL } from '../config'

export function Layout() {
  const { pathname } = useLocation()
  const mainRef = useRef<HTMLElement>(null)
  const firstRender = useRef(true)

  // Move focus to the new page on client-side navigation so screen readers
  // and keyboard users start at the top of the content.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    mainRef.current?.focus()
  }, [pathname])

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <AppBar />
      <StorageNotice />
      <AccountNotice />
      <SyncNotice />
      <main id="main" ref={mainRef} tabIndex={-1} className="page wrap">
        <Outlet />
      </main>
      <footer className="footer">
        <div className="wrap">
          <nav aria-label="Site">
            <Link to="/sources">Sources</Link>
            <Link to="/privacy">Privacy</Link>
            <Link to="/terms">Terms</Link>
            <Link to="/account">Account</Link>
          </nav>
          <p className="footer__licence">
            Lessons ©&nbsp;{PRODUCT_NAME}, licensed under{' '}
            <a href={LESSON_LICENCE_URL} rel="license noopener noreferrer" target="_blank">
              CC BY-NC-SA 4.0
              <span className="visually-hidden"> (opens in a new tab)</span>
            </a>
            . Code under the{' '}
            <a href={`${REPO_URL}/blob/main/LICENSE`} rel="noopener noreferrer" target="_blank">
              Apache License 2.0
              <span className="visually-hidden"> (opens in a new tab)</span>
            </a>
            .
          </p>
        </div>
      </footer>
      <ScrollRestoration />
    </>
  )
}
