interface MasteryRingProps {
  /** 0–100 */
  percent: number
  size?: number
  /** Show the percentage inside the ring. */
  showLabel?: boolean
  /** Hide from assistive tech when the surrounding text already states mastery. */
  decorative?: boolean
}

export function MasteryRing({
  percent,
  size = 44,
  showLabel = true,
  decorative = false,
}: MasteryRingProps) {
  const value = Math.max(0, Math.min(100, Math.round(percent)))
  const stroke = Math.max(3, Math.round(size / 10))
  const radius = (size - stroke) / 2
  const circumference = 2 * Math.PI * radius
  const offset = circumference * (1 - value / 100)

  return (
    <svg
      className="ring"
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      {...(decorative
        ? { 'aria-hidden': true }
        : { role: 'img', 'aria-label': `${value}% mastered` })}
    >
      <circle
        className="ring__track"
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        strokeWidth={stroke}
      />
      <circle
        className="ring__value"
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        opacity={value === 0 ? 0 : 1}
      />
      {showLabel && (
        <text
          className="ring__label"
          x="50%"
          y="50%"
          dominantBaseline="central"
          textAnchor="middle"
          fontSize={Math.round(size / 3.6)}
          aria-hidden="true"
        >
          {value}%
        </text>
      )}
    </svg>
  )
}
