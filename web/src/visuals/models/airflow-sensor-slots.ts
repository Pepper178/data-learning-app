// Twenty sensors wait from 00:00 to 06:00 for partner files; workers have 24 slots.
// Poke holds a slot all night; reschedule frees it between checks every 5 minutes
// (each check is a short task run); deferrable hands the wait to the triggerer.
export type Mode = 'poke' | 'reschedule' | 'deferrable'
export const SENSORS = 20
export const SLOTS = 24
const HOURS = 6

export interface Night {
  slotsHeld: number
  freeSlots: number
  taskStarts: number
}

export function night(mode: Mode): Night {
  if (mode === 'poke')
    return { slotsHeld: SENSORS, freeSlots: SLOTS - SENSORS, taskStarts: SENSORS }
  if (mode === 'reschedule') {
    const checks = SENSORS * ((HOURS * 60) / 5)
    return { slotsHeld: 1, freeSlots: SLOTS - 1, taskStarts: checks }
  }
  return { slotsHeld: 0, freeSlots: SLOTS, taskStarts: SENSORS * 2 }
}

export function note(mode: Mode): string {
  if (mode === 'poke')
    return 'Each sensor sleeps in its slot between checks: 20 of 24 slots are gone all night.'
  if (mode === 'reschedule')
    return 'Each check is a short task run, then the slot is free again (up_for_reschedule). About one slot is busy on average, but 1,440 task runs are started.'
  return 'The triggerer watches all 20 waits; the tasks hold no slot until their files land, then resume once.'
}
