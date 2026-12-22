function gaussian(): number {
  let u = 0
  let v = 0
  while (u === 0) u = Math.random()
  while (v === 0) v = Math.random()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

export function botNumericGuess(answer: number, skill: number): number {
  const mag = Math.max(Math.abs(answer), 1)
  const relative = 0.045 + (1 - skill) * 0.16
  let guess = answer + gaussian() * mag * relative

  if (Number.isInteger(answer)) {
    guess = Math.round(guess)
    if (guess === answer && Math.random() > skill * 0.35) {
      const nudge = Math.max(1, Math.round(mag * 0.01))
      guess += Math.random() < 0.5 ? -nudge : nudge
    }
  } else {
    guess = Math.round(guess * 10) / 10
  }

  return guess
}

export function botQuizChoice(correctIndex: number, skill: number, count = 4): number {
  const hit = 0.38 + skill * 0.48
  if (Math.random() < hit) return correctIndex
  const wrong = Array.from({ length: count }, (_, i) => i).filter((i) => i !== correctIndex)
  return wrong[Math.floor(Math.random() * wrong.length)]
}

export function botAnswerDelayMs(skill: number, maxMs: number): number {
  const min = 900
  const window = Math.max(1200, maxMs * (0.72 - skill * 0.25))
  return Math.min(maxMs - 200, min + Math.random() * window)
}

type Tile = {row: number; col: number; owner: string | null}

// Rank only legal moves. Prefer compact borders, room to expand and pressure on leaders.
export function strategicTarget(board: Tile[], legal: Set<string>, player: string, skill: number) {
  const size = new Map<string, number>()
  for (const {owner} of board) if (owner) size.set(owner, (size.get(owner) ?? 0) + 1)
  let best: Tile | undefined
  let highest = -Infinity
  for (const tile of board) {
    if (!legal.has(tile.row + ':' + tile.col)) continue
    let score = (1 - skill) * Math.random() * 6
    if (tile.owner) score += (size.get(tile.owner) ?? 0) * 1.5
    for (const neighbor of board) {
      const x = tile.row - neighbor.row
      const y = tile.col - neighbor.col
      if (Math.max(Math.abs(x), Math.abs(y), Math.abs(x+y)) !== 1) continue
      if (neighbor.owner === player) score += 1.5
      else if (!neighbor.owner) score += 1
      else if (tile.owner === neighbor.owner) score -= 0.25
    }
    if (score > highest) { highest = score; best = tile }
  }
  return best
}
