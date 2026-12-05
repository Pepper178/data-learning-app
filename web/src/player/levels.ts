/** Level names shown to learners (content guide § 3.3): easy to challenging. */
export const LEVEL_NAMES: Record<number, string> = {
  1: 'Warm-up',
  2: 'Warm-up',
  3: 'Practice',
  4: 'Diagnose',
  5: 'Decide',
}

export function levelLabel(level: number): string {
  return `Level ${level} · ${LEVEL_NAMES[level] ?? ''}`
}
