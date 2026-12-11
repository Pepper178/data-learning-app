import { createContext, useContext } from 'react'

import type { ApiClient } from './api'
import type { RemoteProgress } from '../progress/remote'

export interface Account {
  /** Keycloak subject id. */
  sub: string
  name?: string
  email?: string
}

/** How a delete attempt ended. `cancelled`: the GitHub check was closed; nothing was removed. */
export type DeleteResult = 'deleted' | 'failed' | 'cancelled'

export type AuthStatus = 'anonymous' | 'checking' | 'signed-in'

export interface Auth {
  status: AuthStatus
  account?: Account
  api?: ApiClient
  remote?: RemoteProgress
  /** True when the first sign-in found progress in this browser to offer for import. */
  importOffer: boolean
  /** Set once after the account was deleted, for the confirmation message. */
  deleted: boolean
  /** Why the last sign-in could not start, if it failed. */
  signInError?: string
  signIn(): void
  signOut(): Promise<void>
  /** Delete the sign-in and all server data (after a fresh GitHub check if needed). */
  deleteAccount(): Promise<DeleteResult>
  keepLocalProgress(): Promise<boolean>
  declineLocalProgress(): void
}

const noop = () => undefined

export const AuthContext = createContext<Auth>({
  status: 'anonymous',
  importOffer: false,
  deleted: false,
  signIn: noop,
  signOut: () => Promise.resolve(),
  deleteAccount: () => Promise.resolve('failed' as const),
  keepLocalProgress: () => Promise.resolve(false),
  declineLocalProgress: noop,
})

export function useAuth(): Auth {
  return useContext(AuthContext)
}
