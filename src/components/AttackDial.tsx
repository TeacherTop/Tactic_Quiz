import { useReducedMotion } from 'framer-motion'

type Seat = { id: string; accent: string; name: string }

export function AttackDial({ players, attacker }: { players: Seat[]; attacker: string }) {
  const reduced = useReducedMotion()
  const index = players.findIndex(player => player.id === attacker)
  if (index < 0) return null
  const step = 360 / players.length
  const angle = index * step
  return <svg className="attack-dial" width="54" height="54" viewBox="-32 -32 64 64"
    role="img" aria-label={`Атакует игрок ${players[index].name}`}>
    <circle r="31" fill="#75351c" />
    <circle r="28" fill="#ffdc79" />
    <circle r="21" fill="#fff6d7" />
    {players.map((player, i) => <g key={player.id} transform={`rotate(${i * step})`}>
      <circle cy="-23" r={i === index ? 8 : 6} fill={player.accent} stroke="white" strokeWidth="2" />
    </g>)}
    <g key={attacker} transform={`rotate(${angle})`}>
      {!reduced && <animateTransform attributeName="transform" type="rotate"
        from={String(angle - step)} to={String(angle)} dur="0.8s"
        calcMode="spline" keyTimes="0;1" keySplines="0.2 0.85 0.3 1" />}
      <path d="M0 -16 L7 -4 H3 V9 H-3 V-4 H-7 Z" fill="#65311e" stroke="#fff" strokeWidth="1.2"/>
      <circle r="3" fill="#ffbd30"/>
    </g>
  </svg>
}
