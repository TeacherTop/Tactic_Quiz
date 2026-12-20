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
