import { cellKey } from './arena'

type Position = { row: number; col: number }
type Point = [number, number]
const size = 34
const height = Math.sqrt(3) * size
const origin: Point = [240, 265]
// Flat-topped hexagons. Each offset faces the edge from corner i to i+1.
const offsets = [[1,0], [0,1], [-1,1], [-1,0], [0,-1], [1,-1]] as const
const corners = [[1,0], [.5,.5], [-.5,.5], [-1,0], [-.5,-.5], [.5,-.5]] as const

export function centerFor({row, col}: Position): Point {
  return [origin[0] + row * size * 1.5, origin[1] + (col + row / 2) * height]
}

export function boardBox(cells: Position[]) {
  const radius = Math.max(1, ...cells.map(({row,col}) => Math.max(Math.abs(row),Math.abs(col),Math.abs(row+col))))
  const w = (3 * radius + 3.5) * size
  const h = (2 * radius + 1) * height + size * 2
  return { radius, viewBox: [origin[0]-w/2, origin[1]-h/2, w, h].join(' ') }
}

function vertices({row, col}: Position, scale = 1) {
  // Apply offsets in grid units so adjacent cells share identical endpoints.
  return corners.map(([dx, dy]) => {
    const x = origin[0] + (row * 1.5 + dx * scale) * size
    const y = origin[1] + (col + row / 2 + dy * scale) * height
    return [x, y].join(',')
  })
}

export function pointsFor(cell: Position, scale = 1) {
  return vertices(cell, scale).join(' ')
}

export function territoryEdges<T extends Position>(cells: T[], ownerOf: (cell:T) => string | null) {
  const owners = new Map(cells.map(cell => [cellKey(cell.row,cell.col),ownerOf(cell)]))
  const perimeter: string[] = []
  const frontier: string[] = []
  for (const cell of cells) {
    const owner = ownerOf(cell)
    if (!owner) continue
    const points = vertices(cell)
    offsets.forEach(([dr,dc],i) => {
      const neighbor = owners.get(cellKey(cell.row+dr,cell.col+dc))
      // Opposite edges differ by 3. Emit a shared frontier from one side only.
      if (neighbor === owner || (neighbor && i >= 3)) return
      const edges = neighbor ? frontier : perimeter
      edges.push(`M${points[i]}L${points[(i+1)%6]}`)
    })
  }
  return { perimeter, frontier }
}
