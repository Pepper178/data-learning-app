import { useStorageStatus } from '../progress/hooks'

const MESSAGES = {
  unavailable:
    'This browser is not letting us save progress, so it lasts only until you close the tab.',
  reset: 'Your saved progress could not be read, so it was reset.',
} as const

/** One line under the app bar when progress cannot be saved or was reset. */
export function StorageNotice() {
  const status = useStorageStatus()
  if (status === 'ok') return null
  return (
    <div className="notice" role="status">
      <p className="wrap">{MESSAGES[status]}</p>
    </div>
  )
}
