import { boardBox, centerFor, pointsFor } from '../game/hexGeometry'
import { TerritoryBorders } from './TerritoryBorders'
import { TerrainMark } from './TerrainMark'
import { cellKey, getAvailableCells } from '../game/arena'
import { PLAYER_BY_ID } from '../game/players'
import type { ArenaCell, PlayerId } from '../game/types'

type Props = {
  cells: ArenaCell[]
  activePlayer: PlayerId | null
  selectableKeys?: Set<string>
  lastCapturedKey: string | null
  onCapture: (row: number, col: number) => void
}

export function ArenaGrid({ cells, activePlayer, selectableKeys, lastCapturedKey, onCapture }: Props) {
  const available = selectableKeys ?? (activePlayer ? getAvailableCells(cells, activePlayer) : new Set<string>())
  const activeColor = activePlayer ? PLAYER_BY_ID[activePlayer].accent : '#ffffff'

  const { radius, viewBox } = boardBox(cells)

  return (
    <section className="arena-board-wrap" aria-label={`Гексагональная арена, радиус ${radius}`}>
      <svg
        className="arena-board"
        viewBox={viewBox}
        role="grid"
        aria-label="Гексагональная арена"
        style={{ ['--active-color' as string]: activeColor }}
      >
        {cells.map((cell) => {
          const key = cellKey(cell.row, cell.col)
          const owner = cell.owner ? PLAYER_BY_ID[cell.owner] : null
          const isAvailable = available.has(key)
          const isAttackTarget = Boolean(selectableKeys?.has(key))
          const isSelectable = isAvailable || isAttackTarget
          const isCaptured = lastCapturedKey === key
          return (
            <g
              key={key}
              className={[
                'arena-cell',
                owner ? 'is-owned' : '',
                isAvailable && !isAttackTarget ? 'is-available' : '',
                isAttackTarget ? 'is-attack-target' : '',
                isCaptured ? 'is-captured' : '',
              ].join(' ')}
              style={{ ['--owner-color' as string]: owner?.accent ?? activeColor }}
              role="gridcell"
              tabIndex={isSelectable ? 0 : -1}
              aria-disabled={!isSelectable}
              aria-label={`Сота ${cell.row}, ${cell.col}${owner ? `, ${owner.name}` : ''}`}
              onClick={() => {
                if (isSelectable) onCapture(cell.row, cell.col)
              }}
              onKeyDown={(event) => {
                if (isSelectable && (event.key === 'Enter' || event.key === ' ')) {
                  event.preventDefault()
                  onCapture(cell.row, cell.col)
                }
              }}
            >
              <polygon points={pointsFor(cell)} className="arena-cell-fill" />
              {isAttackTarget && <polygon className="attack-outline" points={pointsFor(cell, .82)} />}
              <TerrainMark center={centerFor(cell)} color={owner?.accent} available={isAvailable}
                captured={isCaptured} variant={Math.abs(cell.row-cell.col)%3} />
            </g>
          )
        })}
        <TerritoryBorders cells={cells} ownerOf={cell => cell.owner} />
      </svg>
    </section>
  )
}
