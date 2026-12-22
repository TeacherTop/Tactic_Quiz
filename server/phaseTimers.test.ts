import { afterEach, expect, it, vi } from 'vitest'
import { emitState, publicState, store } from './index'

afterEach(() => { vi.clearAllTimers(); vi.useRealTimers() })

it('does not let obsolete question timers close a later round', () => {
  vi.useFakeTimers()
  const { state: room } = store.createRoom({ id: 9001, first_name: 'Host' })
  store.joinRoom(room.roomCode, { id: 9002, first_name: 'Guest' }, 'guest-timer')
  store.startGame(room.roomId)
  emitState(room)
  vi.advanceTimersByTime(1000)
  // Both players finish early; the old 20-second timer must be cancelled.
  store.finishAnswering(room.roomId)
  emitState(room)
  vi.advanceTimersByTime(3500)
  expect(room.round).toBe(2)
  expect(room.phase).toBe('expansion')
  vi.advanceTimersByTime(15500)
  expect(room.phase).toBe('expansion')
  expect(room.answers).toEqual({})
  vi.advanceTimersByTime(4500)
  expect(room.phase).toBe('expansion-review')
})

it('shows the final capture for two seconds before opening the next question', () => {
  vi.useFakeTimers()
  const { state: room } = store.createRoom({id:9011,first_name:'Host'})
  store.joinRoom(room.roomCode, {id:9012,first_name:'Guest'}, 'capture-guest')
  store.startGame(room.roomId)
  store.finishAnswering(room.roomId)
  room.turnQueue = [room.hostPlayerId]
  store.beginCapture(room.roomId)
  const [row,col] = room.availableHexes[0].split(':').map(Number)
  store.selectHex(room.roomId, room.hostPlayerId,row,col)
  emitState(room)
  expect(room.phase).toBe('expansion-between')
  expect(room.activePlayerId).toBeNull()
  expect(room.availableHexes).toEqual([])
  expect(room.arena.find(cell => cell.row === row && cell.col === col)?.ownerId).toBe(room.hostPlayerId)
  vi.advanceTimersByTime(1999)
  expect(room.phase).toBe('expansion-between')
  expect(room.round).toBe(1)
  vi.advanceTimersByTime(1)
  expect(room.phase).toBe('expansion')
  expect(room.round).toBe(2)
  expect(room.timerEndsAt! - Date.now()).toBe(20000)
})

it('reveals quiz picks only after submissions close', () => {
  const { state: room } = store.createRoom({ id: 9201, first_name: 'Fox' })
  const guest = store.joinRoom(room.roomCode, { id: 9202, first_name: 'Bear' }, 'reveal-guest')
  store.startGame(room.roomId)
  store.submitAnswer(room.roomId, room.hostPlayerId, 0)
  expect(publicState(room).answers).toEqual({})
  store.submitAnswer(room.roomId, guest.playerId, 1)
  expect(room.phase).toBe('expansion-review')
  expect(publicState(room).answers).toEqual({ [room.hostPlayerId]: 0, [guest.playerId]: 1 })
  store.beginCapture(room.roomId)
  expect(publicState(room).answers).toEqual({})
})

it('keeps the numeric answer private until the duel ends', () => {
  const { state: room } = store.createRoom({ id: 9203, first_name: 'Fox' })
  const guest = store.joinRoom(room.roomCode, { id: 9204, first_name: 'Bear' }, 'numeric-guest')
  store.startGame(room.roomId)
  room.phase = 'battle-number'
  room.currentQuestion = { id: 'numeric-test', type: 'numeric', prompt: 'Сколько?', category: 'Тест', options: [] }
  room.activePlayerId = room.hostPlayerId
  room.selectedAttack = { row: 0, col: 0, ownerId: guest.playerId }
  const questions = (store as unknown as { questionAnswers: Map<string, number> }).questionAnswers
  questions.set(room.roomId, 42)
  store.submitAnswer(room.roomId, room.hostPlayerId, 41)
  expect(publicState(room).roundResult).toBeNull()
  expect(publicState(room).answers).toEqual({})
  store.submitAnswer(room.roomId, guest.playerId, 60)
  expect(room.phase).toBe('battle-result')
  expect(publicState(room).roundResult?.correctNumber).toBe(42)
  expect(publicState(room).answers).toEqual({ [room.hostPlayerId]: 41, [guest.playerId]: 60 })
})

it('runs the deciding quiz and numeric replays on server deadlines without leaking answers', () => {
  vi.useFakeTimers()
  const { state: room } = store.createRoom({ id: 9701, first_name: 'Host' })
  const guest = store.joinRoom(room.roomCode, { id: 9702, first_name: 'Guest' }, 'tie-guest')
  const observer = store.joinRoom(room.roomCode, { id: 9703, first_name: 'Observer' }, 'tie-observer')
  store.startGame(room.roomId)
  const a = room.hostPlayerId, b = guest.playerId
  room.arena = [a,a,a,b,b,b,observer.playerId].map((ownerId,col) => ({ ownerId, row:0, col }))
  room.phase = 'battle-result'
  room.battleRound = 8
  room.activePlayerId = a
  room.timerEndsAt = Date.now() + 10
  emitState(room)
  vi.advanceTimersByTime(10)
  expect(room.phase).toBe('tiebreak')
  expect(room.tiebreak?.ids).toEqual([a,b])
  expect(room.currentQuestion?.type).not.toBe('numeric')
  expect(() => store.submitAnswer(room.roomId, observer.playerId, 0)).toThrow()
  vi.advanceTimersByTime(20000)
  expect(room.phase).toBe('tiebreak-review')
  vi.advanceTimersByTime(3500)
  expect(room.currentQuestion?.type).toBe('numeric')
  store.submitAnswer(room.roomId, a, 17)
  expect(publicState(room).answers).toEqual({})
  store.submitAnswer(room.roomId, b, 17)
  emitState(room)
  expect(publicState(room).answers).toEqual({ [a]:17, [b]:17 })
  vi.advanceTimersByTime(5200)
  expect(room.tiebreak?.round).toBe(3)
  expect(room.currentQuestion?.type).toBe('numeric')
  store.submitAnswer(room.roomId, b, 9)
  vi.advanceTimersByTime(20000 + 5200)
  expect(room.phase).toBe('results')
  expect(room.winnerId).toBe(b)
  expect(room.scores).toEqual({ [a]:300, [b]:300, [observer.playerId]:100 })
})
