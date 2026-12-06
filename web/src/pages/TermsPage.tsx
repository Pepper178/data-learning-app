import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { CONTACT_URL, LESSON_LICENCE_URL, REPO_URL } from '../config'

function External({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} rel="noopener noreferrer" target="_blank">
      {children}
      <span className="visually-hidden"> (opens in a new tab)</span>
    </a>
  )
}

export function TermsPage() {
  return (
    <>
      <h1 className="page__title">Terms</h1>
      <p className="page__lead">
        Pepper Learn is free to use. These terms explain what you can expect from it and what we ask
        in return.
      </p>
      <div className="prose legal">
        <p className="legal__updated">Last updated: 6 December 2026.</p>

        <h2>The content is provided as is</h2>
        <p>
          Lessons, exams, labs and cheat sheets are written with care and checked against the
          sources listed on the <Link to="/sources">Sources</Link> page, but they may contain
          mistakes or go out of date as tools change. They are for learning, not professional
          advice. Before you rely on something at work, check the official documentation of the tool
          and version you use.
        </p>

        <h2>Labs run on your own machine</h2>
        <p>
          Labs show commands for you to run yourself; nothing runs inside this site. Run them on a
          machine or account meant for practice, never on systems you do not own or are not allowed
          to change. You are responsible for what you run.
        </p>

        <h2>Using the lessons</h2>
        <p>
          The lessons and questions are licensed under{' '}
          <External href={LESSON_LICENCE_URL}>CC BY-NC-SA 4.0</External>: you may share and adapt
          them for non-commercial purposes if you credit Pepper Learn and share your version under
          the same licence. The site&apos;s source code is open under the{' '}
          <External href={`${REPO_URL}/blob/main/LICENSE`}>Apache License 2.0</External>. The books
          and documents on the Sources page belong to their authors and publishers.
        </p>

        <h2>Acceptable use</h2>
        <ul>
          <li>Use the site to learn, at a normal pace, like any other visitor.</li>
          <li>
            Do not attack, overload or try to break into the site, and do not copy it in bulk with
            automated tools.
          </li>
          <li>Do not try to access anyone else&apos;s account or progress.</li>
          <li>
            Found a security problem? Report it privately as described in the{' '}
            <External href={`${REPO_URL}/blob/main/SECURITY.md`}>security policy</External>; good
            faith research within that policy is welcome.
          </li>
        </ul>

        <h2>Your account</h2>
        <p>
          An account is optional and uses your GitHub sign-in. You can download your data or delete
          your account at any time on the <Link to="/account">Account</Link> page. Accounts used to
          break these terms may be suspended or removed. What we store and why is explained in the{' '}
          <Link to="/privacy">privacy notice</Link>.
        </p>

        <h2>Availability and changes</h2>
        <p>
          The site is run by one person and may be unavailable at times, change, or close. If it is
          going to close, this will be announced on the site in advance so you can download your
          data. If these terms change, the date above changes with it.
        </p>

        <h2>Liability</h2>
        <p>
          To the extent the law allows, the site is provided without warranties, and the owner is
          not liable for losses that come from using it or from relying on its content. Nothing in
          these terms limits rights you have under the law that cannot be limited.
        </p>

        <h2>Contact</h2>
        <p>
          Questions about these terms: open an issue on{' '}
          <External href={CONTACT_URL}>GitHub</External>.
        </p>
      </div>
    </>
  )
}
