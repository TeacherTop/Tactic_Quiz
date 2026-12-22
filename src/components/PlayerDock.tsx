import { PACING } from '../../shared/pacing'
import { Character } from './Character'
import type { PlayerId } from '../game/types'
import { PLAYERS } from '../game/players'

type Props = {
  players?: { id: string; name: string; accent: string }[]
  playerIds?: PlayerId[]
  selectionMs?: number
  scores: Record<string, number>
  highlight?: string | null
  badges?: Partial<Record<string, string>>
}

export function PlayerDock({ selectionMs, scores, highlight, badges, playerIds, players }: Props) {
  return (
    <aside className="dock">
      {(players ?? PLAYERS.filter(p => !playerIds || playerIds.includes(p.id))).map((p) => (
        <article
          key={p.id}
          className={`dock-card ${highlight === p.id ? 'is-turn' : ''}`}
          style={{ ['--accent' as string]: p.accent }}
        >
          {highlight === p.id && selectionMs !== undefined && (
            <svg className="selection-clock" aria-label={'Осталось секунд ' + Math.ceil(selectionMs / 1000)} role="img">
              <rect pathLength="1" rx="14" stroke={selectionMs <= 3000 ? '#ff472e' : '#ffcd16'}
                strokeDasharray="1" strokeDashoffset={1 - Math.min(1, selectionMs / PACING.selection)} />
            </svg>
          )}
          <Character color={p.accent} />
          <div className="dock-name">{p.name}</div>
          <div className="dock-score">{scores[p.id] ?? 0}</div>
          {badges?.[p.id] ? <div className="dock-badge">{badges[p.id]}</div> : null}
        </article>
      ))}
    </aside>
  )
}
