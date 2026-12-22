import type { Tiebreak } from './tiebreak'
export type MultiplayerPlayerStatus = 'connected' | 'disconnected' | 'bot'
export type MultiplayerRoomStatus = 'waiting' | 'playing' | 'finished'
export type MultiplayerPhase = 'lobby' | 'intro' | 'expansion' | 'expansion-review' | 'expansion-capture' | 'expansion-between' | 'battle-select' | 'battle-approach' | 'battle-warmup' | 'battle-review' | 'battle-result' | 'battle-number' | 'tiebreak' | 'tiebreak-review' | 'results'
export type MultiplayerPlayerId = string

export type MultiplayerRoomSettings = {
  maxPlayers: 2 | 3
  arenaRadius: 1
  categories: string[]
}

export type TelegramUser = {
  id: number
  first_name: string
  last_name?: string
  username?: string
  photo_url?: string
}

export type BrowserGuest = {
  id: string
  name: string
}

export type MultiplayerAuthPayload = {
  nickname?: string
  initData: string
  browserGuest?: BrowserGuest
}

export type PublicQuestion = {
  id: string
  category: string
  type: 'multiple' | 'boolean' | 'numeric'
  prompt: string
  options: string[]
  unit?: string
}

export type MultiplayerPlayer = {
  nickname?: string
  id: MultiplayerPlayerId
  telegramId: number | null
  name: string
  color: string
  status: MultiplayerPlayerStatus
  socketId: string | null
  joinedAt: number
  disconnectedAt: number | null
  botReplacementFor?: MultiplayerPlayerId
}

export type MultiplayerHex = {
  row: number
  col: number
  ownerId: MultiplayerPlayerId | null
}

export type MultiplayerGameState = {
  roomId: string
  roomCode: string
  status: MultiplayerRoomStatus
  phase: MultiplayerPhase
  tiebreak?: Tiebreak
  winnerId?: string
  hostPlayerId: MultiplayerPlayerId
  settings: MultiplayerRoomSettings
  players: MultiplayerPlayer[]
  arena: MultiplayerHex[]
  currentQuestion: PublicQuestion | null
  usedQuestionIds: string[]
  answers: Record<MultiplayerPlayerId, number | number[] | null>
  answerTimes: Record<MultiplayerPlayerId, number>
  scores: Record<MultiplayerPlayerId, number>
  mcStats: Record<MultiplayerPlayerId, { correct: number; total: number }>
  activePlayerId: MultiplayerPlayerId | null
  turnQueue: MultiplayerPlayerId[]
  availableHexes: string[]
  selectedAttack: MultiplayerHex | null
  roundResult: {
    battleWinnerId?: MultiplayerPlayerId
    correctOption?: number
    correctNumber?: number
    correctPlayerIds: MultiplayerPlayerId[]
    numericWinnerId?: MultiplayerPlayerId
    exactBonusPlayerIds: MultiplayerPlayerId[]
  } | null
  round: number
  battleRound: number
  timerEndsAt: number | null
  updatedAt: number
}

export type ClientToServerEvents = {
  clock_sync: (ack: (now: number) => void) => void
  join_room: (payload: MultiplayerAuthPayload & { roomCode: string }, ack: SocketAck<JoinRoomResponse>) => void
  room_settings_updated: (payload: { roomId: string; settings: MultiplayerRoomSettings }, ack: SocketAck<void>) => void
  game_started: (payload: { roomId: string }, ack: SocketAck<void>) => void
  answer_submitted: (payload: { roomId: string; answer: number | number[] }, ack: SocketAck<void>) => void
  hex_selected: (payload: { roomId: string; row: number; col: number }, ack: SocketAck<void>) => void
  attack_chosen: (payload: { roomId: string; row: number; col: number }, ack: SocketAck<void>) => void
}

export type ServerToClientEvents = {
  state_update: (state: MultiplayerGameState) => void
  room_log: (entry: { roomId: string; message: string; at: number }) => void
  error_message: (message: string) => void
}

export type SocketAck<T> = (response: { ok: true; data: T } | { ok: false; error: string }) => void

export type CreateRoomResponse = {
  roomCode: string
  playerId: MultiplayerPlayerId
  state: MultiplayerGameState
}

export type JoinRoomResponse = {
  playerId: MultiplayerPlayerId
  state: MultiplayerGameState
}
