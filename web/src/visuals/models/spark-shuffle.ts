import { partitionOf } from './spark-hash'

// Orders per partition, by country (data from the prototype). One chip = one order.
export const COUNTRIES = ['VN', 'US', 'DE', 'JP'] as const
export type Country = (typeof COUNTRIES)[number]

export const PARTITIONS: readonly (readonly Country[])[] = [
  ['VN', 'US', 'VN', 'DE', 'JP', 'VN'],
  ['US', 'US', 'DE', 'VN', 'JP', 'DE'],
  ['JP', 'VN', 'US', 'DE', 'VN', 'US'],
  ['DE', 'JP', 'VN', 'US', 'JP', 'VN'],
]

export const REDUCERS = [0, 1, 2]
/** Which reduce task owns each key: Spark's hash(country) mod 3. */
export const ownerOf = (country: Country) => partitionOf(country, REDUCERS.length)

/** Per map task: count of orders per country, in first-seen order. */
export function partialCounts(): Map<Country, number>[] {
  return PARTITIONS.map((rows) => {
    const counts = new Map<Country, number>()
    for (const c of rows) counts.set(c, (counts.get(c) ?? 0) + 1)
    return counts
  })
}

export const partials = partialCounts()
export const ROWS = PARTITIONS.flat().length
export const PARTIAL_COUNT = partials.reduce((n, m) => n + m.size, 0)

export const CAPTIONS = [
  `${ROWS} orders sit in ${PARTITIONS.length} partitions, one map task each.`,
  `Each map task counts its own orders per country: ${ROWS} rows become ${PARTIAL_COUNT} partial counts.`,
  `Shuffle: hash(country) sends each partial count to the reduce task that owns that country. Only ${PARTIAL_COUNT} small records cross the network.`,
  `Each reduce task adds up the partial counts for its countries: ${REDUCERS.length} reduce tasks produce ${COUNTRIES.length} totals.`,
] as const
