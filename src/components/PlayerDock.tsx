import { Character } from './Character'
import type { PlayerId } from '../game/types'
import { PLAYERS } from '../game/players'

type Props = {
  players?: { id: string; name: string; accent: string }[]
  playerIds?: PlayerId[]
  scores: Record<string, number>
  highlight?: string | null
  badges?: Partial<Record<string, string>>
}

export function PlayerDock({ scores, highlight, badges, playerIds, players }: Props) {
  return (
    <aside className="dock">
      {(players ?? PLAYERS.filter(p => !playerIds || playerIds.includes(p.id))).map((p) => (
        <article
          key={p.id}
          className={`dock-card ${highlight === p.id ? 'is-turn' : ''}`}
          style={{ ['--accent' as string]: p.accent }}
        >
          <Character color={p.accent} />
          <div className="dock-name">{p.name}</div>
          <div className="dock-score">{scores[p.id] ?? 0}</div>
          {badges?.[p.id] ? <div className="dock-badge">{badges[p.id]}</div> : null}
        </article>
      ))}
    </aside>
  )
}
