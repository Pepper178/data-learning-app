import { useRef, useState, useSyncExternalStore, type ChangeEvent } from 'react'

import { useAuth, type Auth } from '../auth/context'
import { PageTitle } from '../components/PageTitle'
import { useProgress, useProgressState } from '../progress/context'
import { useStats } from '../progress/hooks'
import { localDay } from '../progress/time'
import type { RemoteProgress, SyncStatus } from '../progress/remote'
import { MAX_IMPORT } from '../progress/store'

const SYNC_TEXT: Record<SyncStatus, string> = {
  loading: 'Loading your progress…',
  saving: 'Saving…',
  saved: 'All progress is saved to your account.',
  offline: 'Offline: changes are kept here and saved when the connection is back.',
}

const noSync = () => () => undefined

function SyncLine({ remote }: { remote: RemoteProgress | undefined }) {
  const status = useSyncExternalStore(
    remote?.subscribe ?? noSync,
    () => remote?.getSyncStatus(),
    () => remote?.getSyncStatus(),
  )
  return status ? (
    <p className="muted" role="status">
      {SYNC_TEXT[status]}
    </p>
  ) : null
}

function download(name: string, text: string) {
  const blob = new Blob([text], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

function SignInSection({ auth }: { auth: Auth }) {
  if (auth.status === 'checking') return <p className="page__lead">Signing you in…</p>
  return (
    <>
      <p className="page__lead">
        Your progress is saved in this browser. Sign in with Google or GitHub to keep it in your
        account and use it on any device. Signing in is optional: every lesson works without it.
      </p>
      <div className="actions">
        <button type="button" className="btn btn--solid" onClick={auth.signIn}>
          Sign in
        </button>
      </div>
    </>
  )
}

function SignedInSection({ auth }: { auth: Auth }) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>()
  const { account, api } = auth

  const exportAll = async () => {
    const res = await api?.request('GET', '/export')
    if (!res?.ok) {
      setError('Your data could not be downloaded just now. Try again in a moment.')
      return
    }
    download(`learning-account-${localDay(new Date())}.json`, JSON.stringify(res.data, null, 2))
  }

  const remove = async () => {
    setBusy(true)
    setError(undefined)
    if (!(await auth.deleteAccount())) {
      setBusy(false)
      setError('The account could not be deleted just now. Nothing was removed; try again.')
    }
  }

  return (
    <>
      <p className="page__lead">
        Signed in as <strong>{account?.name ?? 'you'}</strong>
        {account?.email ? ` (${account.email})` : ''}. Your progress is saved to your account.
      </p>
      <SyncLine remote={auth.remote} />
      <div className="actions">
        <button type="button" className="btn" onClick={() => void auth.signOut()}>
          Sign out
        </button>
        <button type="button" className="btn" onClick={() => void exportAll()}>
          Download all my data
        </button>
      </div>

      <h2 className="section-title">Delete account</h2>
      <p>
        Deletes your progress and account record from our server at once. Then the sign-in service
        asks you to sign in again and confirm, and deletes your sign-in too. Progress kept in this
        browser stays until you clear it.
      </p>
      {confirming ? (
        <div className="actions" role="group" aria-label="Confirm deletion">
          <button
            type="button"
            className="btn btn--danger"
            disabled={busy}
            onClick={() => void remove()}
          >
            Yes, delete everything
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => setConfirming(false)}
          >
            Cancel
          </button>
        </div>
      ) : (
        <div className="actions">
          <button type="button" className="btn" onClick={() => setConfirming(true)}>
            Delete my account
          </button>
        </div>
      )}
      {error && (
        <p className="no" role="alert">
          {error}
        </p>
      )}
    </>
  )
}

export function AccountPage() {
  const auth = useAuth()
  const signedIn = auth.status === 'signed-in'
  const progress = useProgress()
  const state = useProgressState()
  const { xp, streak } = useStats()
  const fileRef = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | undefined>()

  const answered = Object.keys(state.questions).length
  const proficient = Object.values(state.lessons).filter((l) => l.proficientAt).length

  const exportFile = () => {
    download(`learning-progress-${localDay(new Date())}.json`, progress.exportData())
    setMessage({ ok: true, text: 'Progress exported. Keep the file to import it elsewhere.' })
  }

  const importFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (file.size > MAX_IMPORT) {
      setMessage({ ok: false, text: 'The file is too large.' })
      return
    }
    const result = progress.importData(await file.text())
    setMessage(
      result.ok
        ? {
            ok: true,
            text: signedIn
              ? 'Progress imported and merged with your account.'
              : 'Progress imported and merged with this browser’s progress.',
          }
        : { ok: false, text: result.error },
    )
  }

  return (
    <>
      <PageTitle>Account</PageTitle>
      <h1 className="page__title">Account</h1>
      {signedIn ? <SignedInSection auth={auth} /> : <SignInSection auth={auth} />}

      <h2 className="section-title">
        {signedIn ? 'Progress in your account' : 'Progress in this browser'}
      </h2>
      <dl className="facts">
        <div>
          <dt>Questions answered</dt>
          <dd>{answered}</dd>
        </div>
        <div>
          <dt>Lessons proficient or better</dt>
          <dd>{proficient}</dd>
        </div>
        <div>
          <dt>Streak</dt>
          <dd>
            {streak} day{streak === 1 ? '' : 's'}
          </dd>
        </div>
        <div>
          <dt>XP</dt>
          <dd>{xp}</dd>
        </div>
      </dl>

      <h2 className="section-title">Move to another browser</h2>
      <p>
        Export saves your progress as a file. Import it in another browser to merge it with the
        progress there{signedIn ? ' or with an account' : ''}.
      </p>
      <div className="actions">
        <button type="button" className="btn btn--solid" onClick={exportFile}>
          Export progress
        </button>
        <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
          Import progress
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="visually-hidden"
          tabIndex={-1}
          aria-label="Progress file to import"
          onChange={(e) => void importFile(e)}
        />
      </div>
      <p className={message ? (message.ok ? 'ok' : 'no') : undefined} role="status">
        {message?.text}
      </p>
    </>
  )
}
