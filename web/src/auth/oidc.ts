// The OIDC client (oidc-client-ts), loaded only when sign-in is involved so anonymous
// visitors never download it. Realm `learn`, public client `web`, Authorization Code
// with PKCE. Tokens stay in memory: a reload signs in again silently through
// Keycloak's session cookie (same origin, in a hidden iframe).
import type { UserManager } from 'oidc-client-ts'

export const CALLBACK_PATH = '/signin-callback'
export const SILENT_PATH = '/silent-renew'
export const POPUP_PATH = '/signin-popup'
/**
 * Identity provider to go to straight away, so Keycloak never shows its own login page.
 * Empty at build time (the auth end-to-end test) means: show Keycloak's page.
 */
export const IDP_HINT: string = import.meta.env.VITE_SIGNIN_IDP ?? 'github'

/** Query parameters for every interactive sign-in. */
export function signInParams(): Record<string, string> {
  return IDP_HINT ? { kc_idp_hint: IDP_HINT } : {}
}
/** Set while the learner is signed in, so a reload knows to try a silent sign-in. */
export const SIGNED_IN_KEY = 'dla.signedIn'

let manager: Promise<UserManager> | undefined

export function userManager(): Promise<UserManager> {
  manager ??= import('oidc-client-ts').then(
    ({ UserManager, WebStorageStateStore, InMemoryWebStorage }) => {
      const origin = window.location.origin
      return new UserManager({
        authority: `${origin}/auth/realms/learn`,
        client_id: 'web',
        redirect_uri: `${origin}${CALLBACK_PATH}`,
        silent_redirect_uri: `${origin}${SILENT_PATH}`,
        popup_redirect_uri: `${origin}${POPUP_PATH}`,
        popupWindowFeatures: { width: 520, height: 680 },
        post_logout_redirect_uri: `${origin}/`,
        response_type: 'code',
        scope: 'openid profile email',
        userStore: new WebStorageStateStore({ store: new InMemoryWebStorage() }),
        automaticSilentRenew: true,
        monitorSession: false,
        loadUserInfo: false,
      })
    },
  )
  return manager
}

export function rememberSignedIn(on: boolean): void {
  try {
    if (on) localStorage.setItem(SIGNED_IN_KEY, '1')
    else localStorage.removeItem(SIGNED_IN_KEY)
  } catch {
    // Storage blocked: the learner signs in again after a reload.
  }
}

export function wasSignedIn(): boolean {
  try {
    return localStorage.getItem(SIGNED_IN_KEY) === '1'
  } catch {
    return false
  }
}

/** Where to go after sign-in: a path on this site only. */
export function safeReturnTo(value: unknown): string {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') ? value : '/'
}

/**
 * Finish a redirect that came back from Keycloak, before the app renders.
 * Returns false when this page load is the hidden silent-renew frame or the sign-in
 * popup, which must not render the app.
 */
export async function handleAuthRedirect(): Promise<boolean> {
  const { pathname } = window.location
  if (pathname === POPUP_PATH) {
    try {
      await (await userManager()).signinPopupCallback()
    } catch {
      // The opener sees the failure (or the closed window) and stays signed out.
    }
    return false
  }
  if (pathname === SILENT_PATH) {
    try {
      await (await userManager()).signinSilentCallback()
    } catch {
      // The parent page sees the failure as a timeout or error.
    }
    return false
  }
  if (pathname === CALLBACK_PATH) {
    let target = '/'
    try {
      const user = await (await userManager()).signinRedirectCallback()
      rememberSignedIn(true)
      target = safeReturnTo(user.state)
    } catch {
      // Cancelled, denied, or the account was just deleted: continue signed out.
      rememberSignedIn(false)
    }
    window.history.replaceState(null, '', target)
  }
  return true
}
