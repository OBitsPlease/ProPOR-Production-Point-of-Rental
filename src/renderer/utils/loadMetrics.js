export function formatFeetAndInches(totalInches) {
  const roundedInches = Math.max(0, Math.round(Number(totalInches) || 0))
  const feet = Math.floor(roundedInches / 12)
  const inches = roundedInches % 12
  return `${feet} ft ${inches} in`
}

export function getLoadMetrics(packed = [], truck) {
  const truckLength = Math.max(0, Number(truck?.length) || 0)
  const truckHeight = Math.max(0, Number(truck?.height) || 0)
  const furthestCaseEnd = packed.reduce(
    (furthest, item) => Math.max(furthest, (Number(item.x) || 0) + (Number(item.l) || 0)),
    0,
  )
  const tallestStack = packed.reduce(
    (tallest, item) => Math.max(tallest, (Number(item.z) || 0) + (Number(item.h) || 0)),
    0,
  )

  return {
    doorClearance: Math.max(0, truckLength - furthestCaseEnd),
    tallestStack,
    truckHeight,
    headroom: Math.max(0, truckHeight - tallestStack),
  }
}
