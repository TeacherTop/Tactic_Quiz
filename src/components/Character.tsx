import { PLAYERS } from '../game/players'

export function Character({ color }: { color: string }) {
  const bear = color === PLAYERS[1].accent
  const lion = color === PLAYERS[2].accent
  const fur = bear ? '#fffdf1' : lion ? '#ffcd49' : '#ff8725'
  return <svg width="38" height="38" className="critter" viewBox="-25 -25 50 50" aria-hidden="true" pointerEvents="none">
    <g stroke="#582627" strokeWidth="2" strokeLinejoin="round" fill={fur}>
      {lion && <path fill="#d94a18" d="M0-22Q9-26 13-18Q24-18 21-7Q28 0 21 7Q23 19 11 18Q6 26 0 21Q-8 26-12 18Q-24 19-21 7Q-28 0-21-7Q-24-18-13-18Q-8-26 0-22Z"/>}
      {[-1,1].map(side => <g key={side} transform={`scale(${side} 1)`}>
        {bear || lion ? <><circle cx="13" cy="-12" r="7"/><circle cx="13" cy="-12" r="4" fill="#ff9475" stroke="none"/></> :
          <><path d="M6-12Q13-21 21-21Q22-11 17-2Z"/><path fill="#783735" stroke="none" d="M11-11L18-17L16-6Z"/></>}
      </g>)}
      <path d="M-17-1Q-16-16 0-16Q16-16 17-1L20 4Q17 17 0 18Q-17 17-20 4Z"/>
      <path d="M-17 3Q-9 0 0 6Q9 0 17 3Q14 15 0 16Q-14 15-17 3" fill={bear ? '#ffdfb6' : '#fff5db'} stroke="none"/>
      {[-8,8].map(x => <g key={x} stroke="none">
        <ellipse cx={x} cy="-1" rx="3.3" ry="4.6" fill="#421e23"/>
        <circle cx={x+1} cy="-3" r="1.25" fill="white"/>
        <ellipse cx={x*1.5} cy="5" rx="3" ry="1.7" fill="#ff906a"/>
      </g>)}
      <path d="M-5 8Q0 15 5 8Q1 19-5 8" fill="#ff776a" strokeWidth="1.5"/>
      <path d="M-3 5Q-4 3 0 3Q4 3 3 5L0 7Z" fill="#482426"/>
      {!bear && !lion && <path d="M-6-14L-8-23L-3-19L0-24L4-19L8-23L6-14Z" fill="#ffdf29" strokeWidth="1.6"/>}
      {bear && <path d="M-10-12Q0-22 10-12L0-14Z" fill="#84dfff" strokeWidth="1.4"/>}
    </g>
  </svg>
}
