import { expect, it } from 'vitest'
import { createArena } from './arena'
import { strategicTarget } from './bots'

it('starts near open neighbors and never takes a forbidden tile', () => {
  const board = createArena(1)
  const legal = new Set(board.map(c => c.row + ':' + c.col))
  expect(strategicTarget(board, legal, 'you', 1)).toMatchObject({row:0, col:0})
  expect(strategicTarget(board, new Set(['1:0']), 'you', 1)).toMatchObject({row:1, col:0})
  expect(strategicTarget(board, new Set(), 'you', 1)).toBeUndefined()
})

it('pressures the larger opponent on a shared front', () => {
  const board = ['alex','you','marina','marina','marina'].map((owner,col) => ({row:0,col,owner}))
  expect(strategicTarget(board, new Set(['0:0','0:2']), 'you', 1)?.owner).toBe('marina')
})
