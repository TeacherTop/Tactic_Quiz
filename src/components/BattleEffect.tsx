import { CELL_POINTS } from '../../shared/territories'

type Props = {
  outcome: 'attack' | 'capture' | 'defend'
  color: string
  center: number[]
}

export function BattleEffect({ outcome, color, center: [x, y] }: Props) {
  return <g transform={`translate(${x} ${y})`} pointerEvents="none" aria-hidden="true">
    <g className={`skirmish ${outcome}`}>
      <path className="impact-ring" d="M32 0 16 28H-16L-32 0-16-28H16Z"
        fill="none" stroke="#fff4ac" strokeWidth="3" />
      {Array.from({ length: 8 }, (_, i) => <g key={i} transform={`rotate(${i * 45 + 15})`}>
        <path className="impact-ray" d="M-2 -21 L0 -35 2 -21Z" fill="#ffdb48" stroke="#fff8d2" />
      </g>)}
      {outcome === 'attack' && <g className="clash" stroke="#763517" strokeWidth="1.6" strokeLinejoin="round">
        {[-1, 1].map(side => <g key={side} transform={`scale(${side} 1) rotate(45)`}>
          <path d="M-2 19V6H2V19Z" fill="#d77d32"/>
          <path d="M-4 7V-15L0-22 4-15V7Z" fill="#fffdf3"/>
          <path d="M-8 6H8V10H-8Z" fill="#ffcd33"/>
        </g>)}
      </g>}
      {outcome === 'defend' && <g className="guard">
        <path d="M0-23Q10-16 21-16V-3Q21 15 0 25Q-21 15-21-3V-16Q-10-16 0-23Z"
          fill={color} stroke="#753615" strokeWidth="6"/>
        <path d="M0-23Q10-16 21-16V-3Q21 15 0 25Q-21 15-21-3V-16Q-10-16 0-23Z"
          fill="none" stroke="#ffe476" strokeWidth="3"/>
        <path d="M-10 0L-3 7 11-7" fill="none" stroke="white" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"/>
      </g>}
      {outcome === 'capture' && <g className="claim">
        <path d="M-12 17V-21" stroke="#69331a" strokeWidth="4" strokeLinecap="round"/>
        <path d="M-12 -20Q-5 -25 6 -20T22 -20L16 -11 22 -2Q14 2 5 -2T-12 -2Z"
          fill={color} stroke="#fff4c3" strokeWidth="2.5"/>
        <text y="17" textAnchor="middle" fill="#fffad4" stroke="#733315" strokeWidth="4"
          paintOrder="stroke" fontWeight="900" fontSize="18">+{CELL_POINTS}</text>
      </g>}
    </g>
  </g>
}
