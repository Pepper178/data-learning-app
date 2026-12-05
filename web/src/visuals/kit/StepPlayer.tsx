import { useEffect, useState } from 'react'

interface StepPlayerProps {
  /** Caption per step; the number of captions is the number of steps. */
  captions: readonly string[]
  step: number
  onStep: (step: number) => void
  /** Milliseconds between steps while playing. */
  interval?: number
}

/** Reset, Back, Play/Pause, Forward and a caption announced on every step. */
export function StepPlayer({ captions, step, onStep, interval = 1600 }: StepPlayerProps) {
  const last = captions.length - 1
  const [playing, setPlaying] = useState(false)
  // While playing, each step schedules the next one; reaching the last step stops.
  useEffect(() => {
    if (!playing) return
    const timer = window.setTimeout(() => {
      const next = Math.min(step + 1, last)
      onStep(next)
      if (next >= last) setPlaying(false)
    }, interval)
    return () => window.clearTimeout(timer)
  }, [playing, step, interval, last, onStep])

  const play = () => {
    if (playing) {
      setPlaying(false)
      return
    }
    if (step >= last) onStep(0)
    setPlaying(true)
  }

  return (
    <div className="stepper">
      <div className="stepper__buttons" role="group" aria-label="Step controls">
        <button
          type="button"
          className="btn"
          onClick={() => {
            setPlaying(false)
            onStep(0)
          }}
          disabled={step === 0 && !playing}
        >
          Reset
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            setPlaying(false)
            onStep(Math.max(0, step - 1))
          }}
          disabled={step === 0}
        >
          Back
        </button>
        <button type="button" className="btn btn--solid" onClick={play} aria-pressed={playing}>
          {playing ? 'Pause' : 'Play'}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            setPlaying(false)
            onStep(Math.min(last, step + 1))
          }}
          disabled={step === last}
        >
          Forward
        </button>
      </div>
      <p className="stepper__caption" aria-live="polite">
        <span className="stepper__count">
          Step {step} of {last}
        </span>{' '}
        {captions[step]}
      </p>
    </div>
  )
}
