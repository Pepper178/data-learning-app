import { useRef, useState, type ChangeEvent } from 'react'

import { PageTitle } from '../components/PageTitle'
import { useProgress, useProgressState } from '../progress/context'
import { useStats } from '../progress/hooks'
import { localDay } from '../progress/time'
import { MAX_IMPORT } from '../progress/store'

export function AccountPage() {
  const progress = useProgress()
  const state = useProgressState()
  const { xp, streak } = useStats()
  const fileRef = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | undefined>()

  const answered = Object.keys(state.questions).length
  const proficient = Object.values(state.lessons).filter((l) => l.proficientAt).length

  const exportFile = () => {
    const blob = new Blob([progress.exportData()], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `learning-progress-${localDay(new Date())}.json`
    a.click()
    URL.revokeObjectURL(url)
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
        ? { ok: true, text: 'Progress imported and merged with this browser’s progress.' }
        : { ok: false, text: result.error },
    )
  }

  return (
    <>
      <PageTitle>Account</PageTitle>
      <h1 className="page__title">Account</h1>
      <p className="page__lead">
        Sign-in is coming soon. Until then your progress is saved in this browser only.
      </p>

      <h2 className="section-title">Progress in this browser</h2>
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
        progress there.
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
