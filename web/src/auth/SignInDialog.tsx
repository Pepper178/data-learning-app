import { useEffect, useRef } from 'react'

interface Props {
  open: boolean
  busy: boolean
  error?: string
  onContinue: () => void
  onClose: () => void
}

/** The app's own sign-in window: one button that opens GitHub in a popup. */
export function SignInDialog({ open, busy, error, onContinue, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const d = ref.current
    if (!d) return
    // jsdom has no showModal; the attribute keeps tests and old browsers working.
    if (open && !d.open) {
      if (typeof d.showModal === 'function') d.showModal()
      else d.setAttribute('open', '')
    }
    if (!open && d.open) {
      if (typeof d.close === 'function') d.close()
      else d.removeAttribute('open')
    }
  }, [open])

  return (
    <dialog
      ref={ref}
      className="signin"
      aria-labelledby="signin-title"
      onClose={onClose}
      onCancel={onClose}
    >
      <h2 id="signin-title" className="signin__title">
        Sign in
      </h2>
      <p className="signin__text">
        Save your progress to your account and pick it up on any device. Lessons work without
        signing in.
      </p>
      <button
        type="button"
        className="btn btn--solid signin__github"
        onClick={onContinue}
        disabled={busy}
      >
        <GitHubIcon />
        {busy ? 'Waiting for GitHub…' : 'Continue with GitHub'}
      </button>
      {error ? (
        <p className="signin__error" role="alert">
          {error}
        </p>
      ) : null}
      <p className="signin__fine">
        We store your name, email and progress only. No password is kept here.
      </p>
      <button type="button" className="btn signin__close" onClick={onClose}>
        Not now
      </button>
    </dialog>
  )
}

function GitHubIcon() {
  return (
    <svg className="signin__icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  )
}
