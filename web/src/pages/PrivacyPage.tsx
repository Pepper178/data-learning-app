import { Link } from 'react-router'

import { CONTACT_URL, REPO_URL } from '../config'

/** Privacy notice. Facts here must match what the stack stores (task 10 findings). */
export function PrivacyPage() {
  return (
    <>
      <h1 className="page__title">Privacy</h1>
      <p className="page__lead">
        Pepper Learn is a free learning site run by one person (the owner, known as Pepper). It
        collects as little as possible: nothing at all while you learn without an account.
      </p>
      <div className="prose legal">
        <p className="legal__updated">Last updated: 6 December 2026.</p>

        <h2>Without an account</h2>
        <p>
          You can use every lesson, exam and lab without signing in. Your progress and your theme
          choice are saved only in this browser (its local storage). They never leave your device,
          and clearing the site&apos;s data in your browser removes them.
        </p>

        <h2>With an account</h2>
        <p>
          Signing in is optional and uses your GitHub account. It saves your progress on the server
          so it follows you across devices. We store:
        </p>
        <ul>
          <li>
            from GitHub: your GitHub user id and username, your name as shown on GitHub, and your
            email address;
          </li>
          <li>
            your learning progress: the answers you chose, lessons and steps completed, review
            dates, exam results, the days you studied and your points;
          </li>
          <li>when your account was created and when each answer or change was saved.</li>
        </ul>
        <p>
          We never receive your GitHub password, and we do not keep the GitHub access token: it is
          used once, during sign-in, to read your profile and email. While you are signed in,
          changes that have not reached the server yet wait in this browser and are sent as soon as
          it is reachable.
        </p>

        <h2>Why</h2>
        <p>
          Only to sign you in and to keep your progress across devices, because you asked for an
          account. Your email is not used to contact you and is never shared or sold. There are no
          ads, no analytics and no third-party trackers, and fonts are served from this site.
        </p>

        <h2>Where it is stored and who helps</h2>
        <ul>
          <li>
            Your account and progress are stored on the owner&apos;s own server, in a database that
            is not reachable from the internet.
          </li>
          <li>
            Encrypted backups are copied every night to Cloudflare R2 storage. Only the owner holds
            the key that can decrypt them.
          </li>
          <li>
            Cloudflare carries all traffic to the site (encryption, caching and protection against
            attacks), so it processes your IP address and request details. It may set its own
            security cookies and collect network error reports.
          </li>
          <li>GitHub handles the sign-in step when you choose to sign in.</li>
        </ul>

        <h2>Cookies and browser storage</h2>
        <p>
          The sign-in service sets cookies needed to sign you in, scoped to the sign-in pages.
          Cloudflare may set security cookies. The site itself uses browser storage only for your
          progress, your theme and a few flags (such as whether you already chose to keep this
          browser&apos;s progress). Nothing is used for advertising or tracking.
        </p>

        <h2>Logs</h2>
        <p>
          The servers keep technical logs to run the site and protect it. Failed sign-in attempts
          are logged with the IP address they came from. Request logs of the learning service record
          only the page and the result, never your IP address, email or sign-in token. Logs are
          rotated automatically and old entries are deleted.
        </p>

        <h2>How long we keep it</h2>
        <ul>
          <li>Account and progress: until you delete your account.</li>
          <li>Sign-in sessions: they end after 7 days without use and after 30 days at most.</li>
          <li>
            Backups: each backup is kept for at most 5 weeks, so deleted data disappears from
            backups within 5 weeks.
          </li>
        </ul>

        <h2>Your choices and rights</h2>
        <ul>
          <li>
            <strong>See and download your data:</strong> <Link to="/account">Account</Link> →
            Download all my data gives you everything we store about you as one file.
          </li>
          <li>
            <strong>Delete your account:</strong> <Link to="/account">Account</Link> → Delete my
            account removes your account and all your progress at once.
          </li>
          <li>
            <strong>Correct your name or email:</strong> they come from GitHub; contact us to have
            them updated.
          </li>
          <li>
            <strong>Withdraw:</strong> deleting your account ends all processing of your data, apart
            from the backups described above.
          </li>
        </ul>

        <h2>Children</h2>
        <p>
          The site is meant for adults and older students learning a profession. Do not create an
          account if you are under 16.
        </p>

        <h2>Contact</h2>
        <p>
          Questions or requests about your data: open an issue on{' '}
          <a href={CONTACT_URL} rel="noopener noreferrer" target="_blank">
            GitHub
            <span className="visually-hidden"> (opens in a new tab)</span>
          </a>{' '}
          without personal details, and the owner will reply there and arrange the rest privately.
          Security problems: please follow the{' '}
          <a href={`${REPO_URL}/blob/main/SECURITY.md`} rel="noopener noreferrer" target="_blank">
            security policy
            <span className="visually-hidden"> (opens in a new tab)</span>
          </a>
          .
        </p>

        <h2>Changes</h2>
        <p>
          If this notice changes, the date above changes with it. Significant changes are also
          announced on the site before they take effect.
        </p>
      </div>
    </>
  )
}
