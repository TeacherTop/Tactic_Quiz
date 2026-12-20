import { Character } from './Character'
import { PLAYERS } from '../game/players'

export function GameHeading({ title, onBack, backLabel = 'Главное меню' }: { title: string; backLabel?: string; onBack: () => void }) {
  return <header className="game-heading">
    <button type="button" className="stats-back" onClick={onBack} aria-label={backLabel} title={backLabel}>
      <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
        <path d="M20 12H4m7-7-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    </button>
    <h2>{title}</h2>
    <Character color={PLAYERS[0].accent}/>
  </header>
}

const symbols = {
  games: 'M6 4h16l5 8-5 9H6l-5-9zM8 9v6m-3-3h6m7 1h.1m3-3h.1',
  wins: 'M7 3h14v6a7 7 0 0 1-14 0ZM7 5H2q0 8 7 8M21 5h5q0 8-7 8M14 16v5m-5 1h10',
  rate: 'M3 19 11 11l5 4 9-10m-9 0h9v9',
  accuracy: 'M23 12a10 10 0 1 1-10-10m5 10a5 5 0 1 1-5-5m0 5L24 1m-4 0v4h5',
}
export function BadgeIcon({ kind }: { kind: keyof typeof symbols }) {
  return <svg viewBox="0 0 28 24" width="28" height="24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
    <path d={symbols[kind]} />
  </svg>
}
