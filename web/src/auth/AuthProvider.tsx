import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { User } from 'oidc-client-ts'

import type { Catalog } from '../progress/catalog'
import { ProgressContext } from '../progress/context'
import { RemoteProgress } from '../progress/remote'
import type { ProgressStore } from '../progress/store'
import { ApiClient, type TokenSource } from './api'
import { AuthContext, type Account, type Auth } from './context'
import { rememberSignedIn, signInParams, userManager, wasSignedIn } from './oidc'
import { SignInDialog } from './SignInDialog'

const DECLINED_PREFIX = 'dla.importDeclined.'
const DELETED_KEY = 'dla.accountDeleted'

function accountOf(user: User): Account {
  const p = user.profile
  const name = p.name ?? p.preferred_username
  return { sub: p.sub, ...(name ? { name } : {}), ...(p.email ? { email: p.email } : {}) }
}

function storage(kind: 'localStorage' | 'sessionStorage'): Storage | undefined {
  try {
    return window[kind]
  } catch {
    return undefined
  }
}

function attempt(fn: () => void) {
  try {
    fn()
  } catch {
    // Storage blocked: the flag is lost, which only costs a repeated question.
  }
}

async function silentUser(): Promise<User | null> {
  const um = await userManager()
  const user = await um.getUser()
  if (user && !user.expired) return user
  return um.signinSilent().catch(() => null)
}

const tokens: TokenSource = {
  token: async () => (await silentUser())?.access_token,
  renew: async () => !!(await (await userManager()).signinSilent().catch(() => null)),
}

interface Props {
  local: ProgressStore
  catalog: Catalog
  children: ReactNode
}

/** Sign-in state, the API client and the progress store that goes with it. */
export function AuthProvider({ local, catalog, children }: Props) {
  const [account, setAccount] = useState<Account | undefined>()
  const [checking, setChecking] = useState(wasSignedIn)
  const [importOffer, setImportOffer] = useState(false)
  const [signInError, setSignInError] = useState<string | undefined>()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [popupBusy, setPopupBusy] = useState(false)
  const [popupError, setPopupError] = useState<string | undefined>()
  const [deleted] = useState(() => {
    const s = storage('sessionStorage')
    const flag = s?.getItem(DELETED_KEY) === '1'
    if (flag) attempt(() => s?.removeItem(DELETED_KEY))
    return flag
  })

  const signedOut = useCallback(() => {
    rememberSignedIn(false)
    setAccount(undefined)
    setImportOffer(false)
    void userManager().then((um) => um.removeUser())
  }, [])

  // A reload while signed in: sign in again silently with Keycloak's session.
  useEffect(() => {
    if (!wasSignedIn()) return
    let cancelled = false
    void silentUser().then((user) => {
      if (cancelled) return
      setChecking(false)
      if (user) setAccount(accountOf(user))
      else rememberSignedIn(false)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const sub = account?.sub
  const api = useMemo(() => (sub ? new ApiClient(tokens, signedOut) : undefined), [sub, signedOut])
  const remote = useMemo(
    () =>
      sub && api
        ? new RemoteProgress(catalog, api, sub, { storage: storage('localStorage') })
        : undefined,
    [sub, api, catalog],
  )

  useEffect(() => {
    if (!remote) return
    remote.start()
    return () => remote.stop()
  }, [remote])

  // First sign-in: offer to keep what this browser learned before (once per account).
  useEffect(() => {
    if (!api || !sub) return
    const s = local.getState()
    const hasLocal =
      Object.keys(s.questions).length > 0 || Object.keys(s.lessons).length > 0 || s.exams.length > 0
    if (!hasLocal || storage('localStorage')?.getItem(DECLINED_PREFIX + sub) === '1') return
    let cancelled = false
    void api.request<{ importedAt: string | null }>('GET', '/me').then((res) => {
      if (!cancelled && res.ok && res.data?.importedAt === null) setImportOffer(true)
    })
    return () => {
      cancelled = true
    }
  }, [api, sub, local])

  const auth = useMemo<Auth>(
    () => ({
      status: account ? 'signed-in' : checking ? 'checking' : 'anonymous',
      account,
      api,
      remote,
      importOffer,
      deleted,
      ...(signInError ? { signInError } : {}),
      signIn: () => {
        // PKCE needs the browser's Web Crypto, which exists only on HTTPS and localhost.
        if (!window.isSecureContext) {
          setSignInError(
            'Sign-in needs a secure connection. Open this site over HTTPS (or as localhost) to sign in. Lessons work here without signing in.',
          )
          return
        }
        setSignInError(undefined)
        setPopupError(undefined)
        setDialogOpen(true)
      },
      signOut: async () => {
        remote?.stop()
        rememberSignedIn(false)
        const um = await userManager()
        await um.signoutRedirect()
      },
      deleteAccount: async () => {
        if (!api || !remote) return false
        const res = await api.request('DELETE', '/me')
        if (res.status !== 204) return false
        remote.stop()
        remote.discardOutbox()
        rememberSignedIn(false)
        attempt(() => storage('sessionStorage')?.setItem(DELETED_KEY, '1'))
        const um = await userManager()
        await um.removeUser()
        await um.signinRedirect({
          state: '/account',
          extraQueryParams: { kc_action: 'delete_account' },
        })
        return true
      },
      keepLocalProgress: async () => {
        if (!api || !remote) return false
        const res = await api.request<{ progress: unknown }>('POST', '/import', local.getState())
        // 409: this account already took a browser's progress; nothing more to do.
        if (!res.ok && res.status !== 409) return false
        if (res.ok) remote.acceptServerState(res.data?.progress)
        setImportOffer(false)
        return true
      },
      declineLocalProgress: () => {
        if (sub) attempt(() => storage('localStorage')?.setItem(DECLINED_PREFIX + sub, '1'))
        setImportOffer(false)
      },
    }),
    [account, checking, api, remote, importOffer, deleted, signInError, local, sub],
  )

  // GitHub opens in a popup, so the learner stays on the page. A blocked popup falls
  // back to a full-page redirect that comes back to the same page.
  const continueWithGitHub = useCallback(() => {
    setPopupBusy(true)
    setPopupError(undefined)
    const { pathname, search } = window.location
    void userManager().then(async (um) => {
      try {
        const user = await um.signinPopup({ extraQueryParams: signInParams() })
        rememberSignedIn(true)
        setAccount(accountOf(user))
        setDialogOpen(false)
      } catch (e) {
        const message = e instanceof Error ? e.message : ''
        if (/popup window|blocked/i.test(message)) {
          await um
            .signinRedirect({ state: pathname + search, extraQueryParams: signInParams() })
            .catch(() => setPopupError('Sign-in could not start. Try again in a moment.'))
          return
        }
        if (!/closed/i.test(message)) setPopupError('Sign-in did not finish. Try again.')
      } finally {
        setPopupBusy(false)
      }
    })
  }, [])

  return (
    <AuthContext value={auth}>
      <ProgressContext value={remote ?? local}>{children}</ProgressContext>
      <SignInDialog
        open={dialogOpen}
        busy={popupBusy}
        {...(popupError ? { error: popupError } : {})}
        onContinue={continueWithGitHub}
        onClose={() => setDialogOpen(false)}
      />
    </AuthContext>
  )
}
