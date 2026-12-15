/**
 * How to load one side of a barbell for a given total weight.
 *
 * Returns null when the weight cannot be made from standard plates, so callers
 * can fall back to showing nothing rather than a misleading partial answer.
 *
 * @param compact  Squeeze out the spaces ("45+25/side") for tight layouts;
 *                 the default is the roomier "45 + 25 / side".
 */
export function plateBreakdown(
  totalWeight: number,
  barWeight = 45,
  { compact = false }: { compact?: boolean } = {},
): string | null {
  const perSide = (totalWeight - barWeight) / 2
  if (perSide < 0) return null
  if (perSide === 0) return 'bar only'

  const available = [45, 35, 25, 10, 5, 2.5]
  const plates: number[] = []
  // Re-round after every subtraction: 2.5 lb plates make the running
  // remainder a repeating binary fraction otherwise.
  let remaining = Math.round(perSide * 100) / 100
  for (const plate of available) {
    while (remaining >= plate - 0.01) {
      plates.push(plate)
      remaining = Math.round((remaining - plate) * 100) / 100
    }
  }
  if (remaining > 0.1) return null // not loadable with standard plates

  return compact ? `${plates.join('+')}/side` : `${plates.join(' + ')} / side`
}
