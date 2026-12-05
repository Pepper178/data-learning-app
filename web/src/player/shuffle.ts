// Options are shown in a random order so position never gives the answer away.

/** Display order of `n` options: a fresh random permutation, or 0..n-1. */
export function optionOrder(n: number, shuffle: boolean, random = Math.random): number[] {
  const order = Array.from({ length: n }, (_, i) => i)
  if (!shuffle) return order
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[order[i], order[j]] = [order[j] as number, order[i] as number]
  }
  return order
}
