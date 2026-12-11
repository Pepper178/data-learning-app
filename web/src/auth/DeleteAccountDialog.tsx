import { useEffect, useId, useRef, useState } from 'react'

const WORD = 'delete'

interface Props {
  open: boolean
  busy: boolean
  error?: string
  onConfirm: () => void
  onExport: () => void
  onClose: () => void
}

/** Confirms deleting the account, in the app. Typing the word guards against a stray click. */
export function DeleteAccountDialog({ open, busy, error, onConfirm, onExport, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [typed, setTyped] = useState('')
  const inputId = useId()

  useEffect(() => {
    const d = ref.current
    if (!d) return
    // jsdom has no showModal; the attribute keeps tests and old browsers working.
    if (open && !d.open) {
      setTyped('')
      if (typeof d.showModal === 'function') d.showModal()
      else d.setAttribute('open', '')
    }
    if (!open && d.open) {
      if (typeof d.close === 'function') d.close()
      else d.removeAttribute('open')
    }
  }, [open])

  const ready = typed.trim().toLowerCase() === WORD

  return (
    <dialog
      ref={ref}
      className="signin"
      aria-labelledby="delete-title"
      onClose={onClose}
      onCancel={(e) => {
        if (busy) e.preventDefault()
        else onClose()
      }}
    >
      <h2 id="delete-title" className="signin__title">
        Delete your account?
      </h2>
      <p className="signin__text">This removes, at once and for good:</p>
      <ul className="signin__list">
        <li>your progress, exam and final-test attempts and review queue</li>
        <li>your account record (name and email) and your sign-in</li>
      </ul>
      <p className="signin__text">
        Progress saved in this browser stays here. You can sign in with GitHub again later to start
        a new, empty account.
      </p>
      <button type="button" className="btn signin__close" onClick={onExport} disabled={busy}>
        Download my data first
      </button>
      <label className="signin__label" htmlFor={inputId}>
        Type <strong>{WORD}</strong> to confirm
      </label>
      <input
        id={inputId}
        className="signin__input"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        value={typed}
        disabled={busy}
        onChange={(e) => setTyped(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && ready && !busy) onConfirm()
        }}
      />
      <p className="signin__fine">
        If you signed in more than a few minutes ago, GitHub opens once more to confirm it is you.
      </p>
      {error ? (
        <p className="signin__error" role="alert">
          {error}
        </p>
      ) : null}
      <button
        type="button"
        className="btn btn--danger signin__github"
        onClick={onConfirm}
        disabled={!ready || busy}
      >
        {busy ? 'Deleting…' : 'Delete my account'}
      </button>
      <button type="button" className="btn signin__close" onClick={onClose} disabled={busy}>
        Cancel
      </button>
    </dialog>
  )
}
