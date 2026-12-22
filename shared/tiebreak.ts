export type Tiebreak<Id extends string = string> = { ids: Id[]; round: number }

export function leaders<Id extends string>(ids: Id[], scores: Record<Id, number>): Id[] {
  const high = Math.max(...ids.map(id => scores[id]))
  return ids.filter(id => scores[id] === high)
}

// The first round is multiple choice. All later rounds compare absolute errors.
// Nobody is eliminated if all miss the quiz or everyone times out.
export function qualifiers<Id extends string>(
  tie: Tiebreak<Id>, answers: Partial<Record<Id, number | number[] | null>>, target: number,
): Id[] {
  const errors = tie.ids.map(id => {
    const answer = answers[id]
    if (typeof answer !== 'number' || !Number.isFinite(answer)) return Infinity
    if (tie.round === 1) return answer === target ? 0 : Infinity
    return Math.abs(answer - target)
  })
  const best = Math.min(...errors)
  return tie.ids.filter((_, i) => errors[i] === best)
}

export function compareFinish(a: string, b: string, scoreA: number, scoreB: number, winner?: string) {
  return scoreB - scoreA || Number(b === winner) - Number(a === winner)
}
