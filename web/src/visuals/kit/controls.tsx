import { useId } from 'react'

interface SliderProps {
  label: string
  min: number
  max: number
  step?: number
  value: number
  onChange: (value: number) => void
  /** How to show the value; also used as the slider's aria-valuetext. */
  format?: (value: number) => string
}

export function Slider({
  label,
  min,
  max,
  step = 1,
  value,
  onChange,
  format = String,
}: SliderProps) {
  const id = useId()
  return (
    <div className="ctl">
      <label className="ctl__label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="ctl__range"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={format(value)}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <output className="ctl__value" htmlFor={id}>
        {format(value)}
      </output>
    </div>
  )
}

interface ToggleProps {
  label: string
  pressed: boolean
  onChange: (pressed: boolean) => void
}

/** A button that is on or off (aria-pressed). */
export function Toggle({ label, pressed, onChange }: ToggleProps) {
  return (
    <button
      type="button"
      className={`btn toggle${pressed ? ' toggle--on' : ''}`}
      aria-pressed={pressed}
      onClick={() => onChange(!pressed)}
    >
      <span className="toggle__dot" aria-hidden="true" />
      {label}
    </button>
  )
}

interface ChoiceProps<T extends string> {
  label: string
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}

/** One of a few options, as a radio group styled as segments. */
export function Choice<T extends string>({ label, options, value, onChange }: ChoiceProps<T>) {
  const name = useId()
  return (
    <fieldset className="ctl choice">
      <legend className="ctl__label">{label}</legend>
      <div className="choice__options">
        {options.map((o) => (
          <label key={o.value} className={`choice__option${o.value === value ? ' is-on' : ''}`}>
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={o.value === value}
              onChange={() => onChange(o.value)}
            />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

interface CheckListProps<T extends string> {
  label: string
  options: readonly T[]
  value: ReadonlySet<T>
  onChange: (value: Set<T>) => void
}

export function CheckList<T extends string>({
  label,
  options,
  value,
  onChange,
}: CheckListProps<T>) {
  return (
    <fieldset className="ctl choice">
      <legend className="ctl__label">{label}</legend>
      <div className="choice__options">
        {options.map((o) => (
          <label key={o} className={`choice__option${value.has(o) ? ' is-on' : ''}`}>
            <input
              type="checkbox"
              checked={value.has(o)}
              onChange={(e) => {
                const next = new Set(value)
                if (e.target.checked) next.add(o)
                else next.delete(o)
                onChange(next)
              }}
            />
            {o}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export type Tone = 'neutral' | 'good' | 'bad'

const NUMERIC =
  /^[-−+]?\d[\d.,]*( ?(of|\/) ?\d[\d.,]*)?( ?(%|[KMGT]i?B?|ms|s|min|h|×))?( \d[\d.,]* ?(ms|s|min|h))*$/

export function Readout({
  value,
  label,
  tone = 'neutral',
}: {
  value: string
  label: string
  tone?: Tone
}) {
  return (
    <div className={`readout readout--${tone}`}>
      {/* Numbers ("3", "225 MB", "2 of 3") get tabular figures so they stay steady as they
          change. Words ("succeeded", "works, not ideal") get a smaller size that breaks only
          between words, so they do not split mid-word in a narrow column. */}
      <span
        className={`readout__value ${NUMERIC.test(value) ? 'readout__value--num' : 'readout__value--text'}`}
      >
        {value}
      </span>
      <span className="readout__label">{label}</span>
    </div>
  )
}

export interface LegendItem {
  label: string
  /** A swatch class from the design system, e.g. "sw-em", "sw-pk", "sw-cat-1". */
  swatch: string
}

export function Legend({ items }: { items: readonly LegendItem[] }) {
  return (
    <ul className="legend" aria-label="Legend">
      {items.map((item) => (
        <li key={item.label}>
          <span className={`legend__swatch ${item.swatch}`} aria-hidden="true" />
          {item.label}
        </li>
      ))}
    </ul>
  )
}
