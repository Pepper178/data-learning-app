// How Spark picks a shuffle partition: Murmur3 (32 bits, seed 42) of the key, then a
// non-negative modulo. Ported from
// https://github.com/apache/spark/blob/master/common/unsafe/src/main/java/org/apache/spark/unsafe/hash/Murmur3_x86_32.java
// and compared with SELECT hash(...) on Spark 4.3.0.

/** An INT, a STRING or NULL in the key column. */
export type Key = number | string | null

const SEED = 42

const mixK1 = (k: number) => {
  const h = Math.imul(k, 0xcc9e2d51)
  return Math.imul((h << 15) | (h >>> 17), 0x1b873593)
}
const mixH1 = (h: number, k: number) => {
  const x = h ^ k
  return (Math.imul((x << 13) | (x >>> 19), 5) + 0xe6546b64) | 0
}
const finish = (h: number, length: number) => {
  let x = h ^ length
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b)
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35)
  return (x ^ (x >>> 16)) | 0
}

/** What `SELECT hash(key)` returns. A null leaves the seed as it is, so nulls all meet. */
export function hash(key: Key): number {
  if (key === null) return SEED
  if (typeof key === 'number') return finish(mixH1(SEED, mixK1(key)), 4)
  const bytes = new DataView(new Uint8Array(new TextEncoder().encode(key)).buffer)
  const words = bytes.byteLength - (bytes.byteLength % 4)
  let h = SEED
  for (let i = 0; i < words; i += 4) h = mixH1(h, mixK1(bytes.getInt32(i, true)))
  for (let i = words; i < bytes.byteLength; i++) h = mixH1(h, mixK1(bytes.getInt8(i)))
  return finish(h, bytes.byteLength)
}

export function partitionOf(key: Key, partitions: number): number {
  return ((hash(key) % partitions) + partitions) % partitions
}

/** Customer 12 is written c12; a text key stays as it is. */
export const keyName = (key: Key) =>
  key === null ? 'null' : typeof key === 'number' ? `c${key}` : key
