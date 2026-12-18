import { useEffect, useState } from 'react'

const key = (attemptId: string) => `final-timer:${attemptId}`

function readStart(attemptId: string): number | undefined {
  try {
    const v = Number(localStorage.getItem(key(attemptId)))
    return Number.isFinite(v) && v > 0 ? v : undefined
  } catch {
    return undefined
  }
}

function clock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

/**
 * An optional practice timer, like the real exam's time limit. Off until the learner turns it
 * on; it never submits for them. Kept in this browser only (localStorage), per attempt.
 */
export function Timer({ attemptId, minutes }: { attemptId: string; minutes: number }) {
  const [start, setStart] = useState<number | undefined>(() => readStart(attemptId))
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (start === undefined) return
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [start])

  const turnOn = () => {
    const t = Date.now()
    try {
      localStorage.setItem(key(attemptId), String(t))
    } catch {
      // Storage full or blocked: the timer still runs for this visit.
    }
    setStart(t)
    setNow(t)
  }
  const turnOff = () => {
    try {
      localStorage.removeItem(key(attemptId))
    } catch {
      // Nothing to clean up.
    }
    setStart(undefined)
  }

  if (start === undefined) {
    return (
      <p className="timer">
        <button type="button" className="btn" onClick={turnOn}>
          Start a {minutes}-minute timer
        </button>{' '}
        <span className="muted">Optional, like the real exam. It never submits for you.</span>
      </p>
    )
  }
  const left = start + minutes * 60_000 - now
  return (
    <p className={`timer${left <= 0 ? ' timer--over' : ''}`}>
      <span className="timer__clock">
        {left > 0 ? `${clock(left)} left` : 'Time is up'}
        <span className="visually-hidden"> of {minutes} minutes</span>
      </span>
      {left <= 0 && <span> In the real exam your answers would be submitted now.</span>}{' '}
      <button type="button" className="btn" onClick={turnOff}>
        Stop timer
      </button>
    </p>
  )
}
