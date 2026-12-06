// The 200 GB inventory table is fully overwritten every night. Each overwrite is a
// snapshot whose files stay until it expires.
export const TABLE_GB = 200

export interface Retention {
  snapshots: number
  storageGb: number
  timeTravelDays: number
}

export function retain(nights: number, expire: boolean, keepDays: number): Retention {
  const kept = expire ? Math.min(nights, Math.max(1, keepDays)) : nights
  return { snapshots: kept, storageGb: kept * TABLE_GB, timeTravelDays: kept - 1 }
}

export function formatGb(gb: number): string {
  return gb >= 1_000 ? `${(gb / 1_000).toFixed(1)} TB` : `${gb} GB`
}
