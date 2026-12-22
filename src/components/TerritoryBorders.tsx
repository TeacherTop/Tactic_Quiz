import { territoryEdges } from '../game/hexGeometry'

export function TerritoryBorders<T extends { row:number; col:number }>({cells, ownerOf}: {
  cells: T[]
  ownerOf: (cell:T) => string | null
}) {
  const {perimeter, frontier} = territoryEdges(cells, ownerOf)
  const shared = frontier.join('')
  return <g className="territory-borders" aria-hidden="true" pointerEvents="none"
    fill="none" strokeLinecap="round" strokeLinejoin="round">
    <path d={perimeter.join('') + shared} stroke="#69331e" strokeWidth="3.6"/>
    <path d={shared} stroke="#fff1bc" strokeWidth="1.55"/>
  </g>
}
