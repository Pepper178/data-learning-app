import { useState } from 'react'

import { useAuth } from '../auth/context'

/** Account news under the app bar: the first-sign-in import offer, or a deletion notice. */
export function AccountNotice() {
  const { importOffer, deleted, signInError, keepLocalProgress, declineLocalProgress } = useAuth()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  if (signInError) {
    return (
      <div className="notice" role="alert">
        <p className="wrap">{signInError}</p>
      </div>
    )
  }
  if (deleted) {
    return (
      <div className="notice notice--offer" role="status">
        <p className="wrap">
          Your account was deleted. Progress kept in this browser is still here until you clear it.
          To remove the app from your GitHub account too, open{' '}
          <a href="https://github.com/settings/applications" rel="noreferrer" target="_blank">
            GitHub’s authorized apps
          </a>
          .
        </p>
      </div>
    )
  }
  if (!importOffer) return null

  const keep = async () => {
    setBusy(true)
    const ok = await keepLocalProgress()
    setBusy(false)
    setFailed(!ok)
  }

  return (
    <section className="notice notice--offer" aria-labelledby="import-offer-title">
      <div className="wrap notice__body">
        <div>
          <h2 id="import-offer-title" className="notice__title">
            Keep the progress from this browser?
          </h2>
          <p>
            You learned here before signing in. Keep it to add it to your account, once. It stays in
            this browser either way.
          </p>
          {failed && (
            <p className="no" role="alert">
              It could not be saved just now. Try again in a moment.
            </p>
          )}
        </div>
        <div className="actions">
          <button
            type="button"
            className="btn btn--solid"
            disabled={busy}
            onClick={() => void keep()}
          >
            Keep it
          </button>
          <button type="button" className="btn" disabled={busy} onClick={declineLocalProgress}>
            Not now
          </button>
        </div>
      </div>
    </section>
  )
}
