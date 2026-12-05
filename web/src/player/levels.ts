export const LEVEL_NAMES: Record<number, string> = {
  1: 'Recall',
  2: 'Understand',
  3: 'Apply',
  4: 'Analyze',
  5: 'Evaluate',
}

export function levelLabel(level: number): string {
  return `Level ${level} · ${LEVEL_NAMES[level] ?? ''}`
}
