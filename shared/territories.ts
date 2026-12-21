export const CELL_POINTS = 100

export function territoryScores<Id extends string>(players: readonly Id[], owners: readonly (Id | null)[]): Record<Id, number> {
  const scores = Object.fromEntries(players.map(id => [id, 0])) as Record<Id, number>
  for (const owner of owners) {
    if (owner !== null && Object.hasOwn(scores, owner)) scores[owner] += CELL_POINTS
  }
  return scores
}

// Speed breaks equal distances only in the contest for the last neutral cell.
export function lastCellWinner<Id extends string>(
  players: readonly Id[], target: number,
  answers: Partial<Record<Id, number | number[] | null>>,
  times: Partial<Record<Id, number | null>>,
): Id | undefined {
  let winner: Id | undefined
  let best = Infinity
  for (const id of players) {
    const value = answers[id]
    if (typeof value !== 'number' || !Number.isFinite(value)) continue
    const distance = Math.abs(value - target)
    if (!winner || distance < best || (distance === best && (times[id] ?? Infinity) < (times[winner] ?? Infinity))) {
      winner = id
      best = distance
    }
  }
  return winner
}
