// One query, run four times, scans 12 GB of `fct_orders` files in object storage.
// Each compute node (CN) scans its share and keeps a local disk cache (LRU-style eviction). A share that
// is larger than the cache evicts itself during the scan, so it never hits.
// Example speeds per CN: 0.5 GB/s from object storage, 2 GB/s from the local cache.
export const SCAN_GB = 12
const S3_GBPS = 0.5
const CACHE_GBPS = 2

export type Cns = 1 | 3
export type CacheGb = 0 | 6 | 24
export type Event = 'none' | 'restart' | 'new-node'

export interface Settings {
  cns: Cns
  cacheGb: CacheGb
  /** What happens to the CNs before run 3. */
  event: Event
}

export interface Run {
  n: number
  warm: boolean
  fromCacheGb: number
  fromS3Gb: number
  seconds: number
  note: string
}

export function runs(s: Settings): Run[] {
  const share = SCAN_GB / s.cns
  const fits = share <= s.cacheGb
  const out: Run[] = []
  let cached = false
  for (let n = 1; n <= 4; n++) {
    let note = ''
    if (n === 3 && s.event === 'new-node') {
      cached = false
      note = 'New CNs start with empty caches. '
    }
    if (n === 3 && s.event === 'restart') note = 'The cache is on a volume, so it survives. '
    const warm = cached && fits
    const fromCacheGb = warm ? SCAN_GB : 0
    const fromS3Gb = SCAN_GB - fromCacheGb
    const seconds = Math.round((share / (warm ? CACHE_GBPS : S3_GBPS)) * 10) / 10
    if (!warm) {
      if (s.cacheGb === 0) note += 'No cache: every run reads object storage.'
      else if (!fits)
        note += `Each CN reads ${share} GB but caches ${s.cacheGb} GB: the scan evicts itself.`
      else note += 'Cold: read from object storage and fill the cache.'
    } else note += 'Warm: all files come from local disk.'
    out.push({ n, warm, fromCacheGb, fromS3Gb, seconds, note })
    if (fits) cached = true
  }
  return out
}
