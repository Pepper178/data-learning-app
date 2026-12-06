import { useSyncExternalStore } from 'react'

import { useAuth } from '../auth/context'

const noSync = () => () => undefined

/** One line under the app bar while the signed-in learner's changes cannot reach the server. */
export function SyncNotice() {
  const { remote } = useAuth()
  const status = useSyncExternalStore(
    remote?.subscribe ?? noSync,
    () => remote?.getSyncStatus(),
    () => remote?.getSyncStatus(),
  )
  if (status !== 'offline') return null
  return (
    <div className="notice" role="status">
      <p className="wrap">
        Can&apos;t reach the server right now. Keep learning: your progress is kept in this browser
        and will sync when the connection is back.
      </p>
    </div>
  )
}
