import { useLayoutEffect, useRef } from 'react'
import { Character } from './Character'

type Props = {
  center: [number, number]
  color?: string
  available: boolean
  captured?: boolean
  variant: number
}

export function TerrainMark({center: [x,y], color, available, captured, variant}: Props) {
  const previous = useRef(color)
  const piece = useRef<SVGGElement>(null)
  useLayoutEffect(() => {
    const changed = previous.current !== color
    previous.current = color
    if (color && (changed || captured)) piece.current?.classList.add('landing')
  }, [color, captured])

  return <g transform={`translate(${x} ${y})`} pointerEvents="none" aria-hidden="true">
    <path className="tile-rim" d="M-28 0L-14-24H14L28 0" fill="none" stroke="#fff9cd" strokeWidth="2" opacity=".65"/>
    <path className="tile-rim" d="M-28 0L-14 24H14L28 0" fill="none" stroke="#843816" strokeWidth="2" opacity=".23"/>
    <ellipse cy="12" rx="15" ry="4" fill="#632415" opacity=".22"/>
    {color ? <g key={color} ref={piece}>
      <g className="bounce">
        <g transform="translate(-19 -21)"><Character color={color}/></g>
      </g>
      <g className="claim-fx">
        <circle r="21" fill="none" stroke="#fff9a8" strokeWidth="3" />
        {[0,72,144,216,288].map(d => <g key={d} transform={`rotate(${d})`}>
          <path d="M0-34L2-30L7-29L3-26L4-21L0-23L-4-21L-3-26L-7-29L-2-30Z" fill="#ffe43a" stroke="#a74013"/>
        </g>)}
      </g>
    </g> : available ? <g stroke="#8c421d" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round">
      <path d="M-6 12V-14" /><path d="M-6-13Q0-17 6-13L14-12L10-6L14-1Q7 1 1-2L-6-1Z" fill="var(--active-color)"/>
      <circle cx="-6" cy="-15" r="2" fill="#fff492"/>
    </g> : variant===0 ? <g stroke="#9d542b" strokeWidth="1.8" strokeLinejoin="round">
      <path fill="#cd7949" d="M-18 11L-6-8L-1-2L6-15L19 11Z"/>
      <path fill="#fff8d5" d="M-1-2L6-15L12-3L6-6L3-2Z"/>
    </g> : variant===1 ? <g stroke="#9f4823" strokeWidth="2">
      <path d="M-6 12V0M7 12V4" strokeWidth="4"/>
      <path fill="#ff862a" d="M-6 6C-24 7-11-16-6-16S12 6-6 6"/>
      <path fill="#ffc21d" d="M7 8C-5 8 3-9 7-9S22 8 7 8"/>
    </g> : <g stroke="#924223" strokeWidth="2">
      <rect x="-13" y="-8" width="26" height="19" rx="4" fill="#e78230"/>
      <path d="M-13 0H13M-8-8V11M8-8V11" stroke="#ffdb48" strokeWidth="3"/>
      <rect x="-3" y="-3" width="6" height="7" rx="1" fill="#fff290"/>
    </g>}
  </g>
}
