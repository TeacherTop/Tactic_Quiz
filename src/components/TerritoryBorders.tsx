import { territoryEdges } from '../game/hexGeometry'

export function TerritoryBorders<T extends { row:number; col:number }>({cells, ownerOf}: {
  cells: T[]
  ownerOf: (cell:T) => string | null
}) {
  const {perimeter, frontier} = territoryEdges(cells, ownerOf)
  return <g className="territory-borders" aria-hidden="true" pointerEvents="none"
    fill="none" strokeLinecap="round" strokeLinejoin="round">
    <path d={perimeter.join('')} stroke="#69331e" strokeWidth="1.5"/>
    <path d={frontier.join('')} stroke="#fff" strokeOpacity=".55" strokeWidth="1"/>
  </g>
}
