import { expect, it } from 'vitest'
import { createArena, getNeighbors } from './arena'
import { pointsFor, territoryEdges } from './hexGeometry'

type Cell = { row:number; col:number; owner:string|null }
const edges = (cells: Cell[]) => territoryEdges(cells, c => c.owner)
const middle = { row:0, col:0, owner:'a' }

it.each(getNeighbors(0,0))('removes precisely the common edge toward (%i,%i)', (row,col) => {
  const neighbor = {row,col,owner:'a'}
  const { perimeter,frontier } = edges([middle,neighbor])
  expect(perimeter).toHaveLength(10)
  expect(frontier).toHaveLength(0)
  const border = edges([middle,{...neighbor,owner:'b'}]).frontier
  expect(border).toHaveLength(1)
  for(const point of border[0].slice(1).split('L')) {
    expect(pointsFor(middle).split(' ')).toContain(point)
    expect(pointsFor(neighbor).split(' ')).toContain(point)
  }
  expect(edges([middle,{...neighbor,owner:null}]).perimeter).toHaveLength(6)
})
it.each([1,2,3])('keeps only the outer rim on a full radius %i board', radius => {
  const cells = createArena(radius)
  expect(edges(cells)).toEqual({ perimeter:[],frontier:[] })
  const filled = edges(cells.map(cell => ({...cell,owner:'a'})))
  expect(filled.frontier).toHaveLength(0)
  expect(filled.perimeter).toHaveLength(6*(2*radius+1))
})
it('keeps the inner boundary of an enclave until capture', () => {
  const ring = getNeighbors(0,0).map(([row,col]) => ({row,col,owner:'b'}))
  expect(edges([...ring,middle]).frontier).toHaveLength(6)
  expect(edges(ring).perimeter).toHaveLength(24)
  expect(edges([...ring,{...middle,owner:'b'}]).perimeter).toHaveLength(18)
})
it('splits the region when an opponent takes the connecting cell', () => {
  const ends = [-1,1].map(row => ({...middle,row}))
  expect(edges(ends).perimeter).toHaveLength(12)
  expect(edges([...ends,middle]).perimeter).toHaveLength(14)
  expect(edges([...ends,{...middle,owner:'b'}]).frontier).toHaveLength(2)
})
