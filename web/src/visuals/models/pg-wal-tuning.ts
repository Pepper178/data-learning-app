// How max_wal_size decides what starts a checkpoint, for a steady write load. Checked against
// https://www.postgresql.org/docs/17/wal-configuration.html and CalculateCheckpointSegments in
// xlog.c (REL_17_STABLE): WAL volume requests a checkpoint at
// max_wal_size / (1 + checkpoint_completion_target).
// Ignores full page images, which make frequent checkpoints log even more WAL.

/** Example load. */
export const LOAD_MB_PER_S = 40
export const SIZES_GB = [1, 2, 4, 8, 16, 32] as const

const TIMEOUT_S = 300
const COMPLETION_TARGET = 0.9
const WARNING_S = 30
const HOUR_S = 3600

export interface Tuning {
  /** Seconds from one checkpoint start to the next. */
  interval: number
  timed: number
  requested: number
  /** checkpoint_warning logs a message: requested checkpoints closer than 30 s. */
  warns: boolean
  /** WAL since the last completed checkpoint's redo point, at its largest. */
  replayGb: number
}

export function tune(maxWalGb: number): Tuning {
  const byVolume = (maxWalGb * 1024) / (1 + COMPLETION_TARGET) / LOAD_MB_PER_S
  const requested = byVolume < TIMEOUT_S
  const seconds = Math.min(byVolume, TIMEOUT_S)
  const perHour = Math.floor(HOUR_S / seconds)
  // The old redo point counts until the next checkpoint completes, 0.9 of an interval later.
  const replayMb = seconds * (1 + COMPLETION_TARGET) * LOAD_MB_PER_S
  return {
    interval: Math.round(seconds),
    timed: requested ? 0 : perHour,
    requested: requested ? perHour : 0,
    warns: requested && seconds < WARNING_S,
    replayGb: Math.round((replayMb / 1024) * 10) / 10,
  }
}
