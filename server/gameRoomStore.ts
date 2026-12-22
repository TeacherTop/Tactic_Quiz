import { botNumericGuess, botQuizChoice, strategicTarget } from '../src/game/bots'
import { leaders, qualifiers } from '../shared/tiebreak'
import { lastCellWinner, territoryScores } from '../shared/territories'
import { PACING } from '../shared/pacing'
import { numericDuel } from '../shared/battleRules'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { MultiplayerGameState, MultiplayerHex, MultiplayerPlayerId, MultiplayerRoomSettings, PublicQuestion, TelegramUser } from '../shared/multiplayer'

type StoredQuestion = {
  category: string
  type: 'multiple' | 'boolean'
  question: string
  correct_answer: string
  answers: string[]
}

const PLAYER_COLORS = ['#b55239', '#6f8d32', '#58758f']
const ROOM_SIZE = 3
const ANSWER_MS = 20000
const MAX_BATTLE_ROUNDS = 9
const QUESTION_BANK_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../question_bank')
const BANK = [QUESTION_BANK_DIR, path.join(QUESTION_BANK_DIR, 'question_text'), path.join(QUESTION_BANK_DIR, 'question_num')]
  .flatMap(directory => (fs.existsSync(directory) ? fs.readdirSync(directory) : [])
    .filter(file => file.endsWith('.json'))
    .sort((left, right) => questionBankFileNumber(left) - questionBankFileNumber(right) || left.localeCompare(right))
    .flatMap(file => JSON.parse(fs.readFileSync(path.join(directory, file), 'utf8')) as StoredQuestion[]))

const QUESTIONS = BANK.filter(question => question.type === 'multiple' || question.type === 'boolean')
const FALLBACK_NUMERIC_QUESTIONS = [
  { id: 'numeric-cube', prompt: 'Сколько граней у куба?', answer: 6, unit: '' },
  { id: 'numeric-piano', prompt: 'Сколько клавиш у стандартного фортепиано?', answer: 88, unit: '' },
  { id: 'numeric-chess-board', prompt: 'Сколько клеток на стандартной шахматной доске?', answer: 64, unit: '' },
  { id: 'numeric-leap-year', prompt: 'Сколько дней в високосном году?', answer: 366, unit: '' },
  { id: 'numeric-olympic-rings', prompt: 'Сколько колец изображено на олимпийском символе?', answer: 5, unit: '' },
  { id: 'numeric-gagarin', prompt: 'В каком году Юрий Гагарин полетел в космос?', answer: 1961, unit: 'год' },
  { id: 'numeric-spb', prompt: 'В каком году основан Санкт-Петербург?', answer: 1703, unit: 'год' },
  { id: 'numeric-football', prompt: 'Сколько футболистов одной команды одновременно на поле?', answer: 11, unit: '' },
  { id: 'numeric-periodic-table', prompt: 'Сколько химических элементов официально входит в современную периодическую таблицу?', answer: 118, unit: '' },
  { id: 'numeric-bones', prompt: 'Сколько костей в скелете взрослого человека?', answer: 206, unit: '' },
] as const
const numericBank = (BANK as unknown as {type:string; id:string; category:string; question:string; correct_answer:number}[]).filter(question => question.type === 'numeric').map(question => ({id:question.id, category:question.category, prompt:question.question, answer:Number(question.correct_answer), unit:''}))
const NUMERIC_QUESTIONS = numericBank.length ? numericBank : FALLBACK_NUMERIC_QUESTIONS
const DIRECTIONS: [number, number][] = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]]

function createArena(radius: 1): MultiplayerHex[] {
  const cells: MultiplayerHex[] = []
  for (let row = -radius; row <= radius; row += 1) {
    for (let col = -radius; col <= radius; col += 1) {
      if (Math.abs(row + col) > radius) continue
      cells.push({ row, col, ownerId: null })
    }
  }
  return cells
}

function cellKey(row: number, col: number): string {
  return `${row}:${col}`
}

function getNeighbors(row: number, col: number, radius: 1 | 2 | 3 = 2): [number, number][] {
  return DIRECTIONS
    .map(([rowOffset, colOffset]) => [row + rowOffset, col + colOffset] as [number, number])
    .filter(([neighborRow, neighborCol]) => Math.abs(neighborRow) <= radius
      && Math.abs(neighborCol) <= radius
      && Math.abs(neighborRow + neighborCol) <= radius)
}

function playerIds(room: MultiplayerGameState): string[] {
  return room.players.filter((player) => !player.botReplacementFor).map((player) => player.id)
}

function mapScores(room: MultiplayerGameState): Record<string, number> {
  return territoryScores(playerIds(room), room.arena.map(cell => cell.ownerId))
}

function blankMcStats(room: MultiplayerGameState): Record<string, { correct: number; total: number }> {
  return Object.fromEntries(playerIds(room).map((id) => [id, { correct: 0, total: 0 }]))
}

function arenaRadiusFromCells(arena: MultiplayerHex[]): 1 | 2 | 3 {
  return arena.length <= 7 ? 1 : arena.length <= 19 ? 2 : 3
}

function availableCells(arena: MultiplayerHex[], playerId: string): string[] {
  const occupied = new Set(arena.filter((cell) => cell.ownerId).map((cell) => cellKey(cell.row, cell.col)))
  const owned = arena.filter((cell) => cell.ownerId === playerId)
  const available = new Set<string>()
  for (const cell of owned) {
    for (const [row, col] of getNeighbors(cell.row, cell.col, arenaRadiusFromCells(arena))) {
      const key = cellKey(row, col)
      if (!occupied.has(key)) available.add(key)
    }
  }
  if (available.size > 0) return [...available]
  return arena.filter((cell) => !cell.ownerId).map((cell) => cellKey(cell.row, cell.col))
}

function attackTargets(arena: MultiplayerHex[], playerId: string): MultiplayerHex[] {
  if (!arena.some(cell => cell.ownerId === playerId)) return arena.filter(cell => cell.ownerId && cell.ownerId !== playerId)
  const targets = new Set<string>()
  for (const cell of arena.filter((candidate) => candidate.ownerId === playerId)) {
    for (const [row, col] of getNeighbors(cell.row, cell.col, arenaRadiusFromCells(arena))) {
      const target = arena.find((candidate) => candidate.row === row && candidate.col === col)
      if (target?.ownerId && target.ownerId !== playerId) targets.add(cellKey(target.row, target.col))
    }
  }
  return arena.filter((cell) => targets.has(cellKey(cell.row, cell.col)))
}

function firstAttacker(room: MultiplayerGameState): string | null {
  return playerIds(room).find((id) => attackTargets(room.arena, id).length > 0) ?? null
}

function finishRoom(room: MultiplayerGameState, winner: string): void {
  room.winnerId = winner
  room.currentQuestion = null
  room.roundResult = null
  room.selectedAttack = null
  room.status = 'finished'
  room.phase = 'results'
  room.activePlayerId = null
  room.availableHexes = []
  room.timerEndsAt = null
}

function expectedAnswerers(room: MultiplayerGameState): string[] {
  if (room.phase === 'tiebreak') return room.tiebreak!.ids
  if (!['battle-number', 'battle-warmup'].includes(room.phase)) return playerIds(room)
  return [room.activePlayerId, room.selectedAttack?.ownerId].filter((id): id is string => Boolean(id))
}

function roomCode(): string {
  return String(Math.floor(100000 + Math.random() * 900000))
}

function questionBankFileNumber(file: string): number {
  return Number(file.match(/^my_game_question(\d+)\.json$/)?.[1] ?? Number.MAX_SAFE_INTEGER)
}

function pickQuestionIndex(usedIds: string[], categories: string[]): number {
  const categorySet = new Set(categories)
  const available = QUESTIONS
    .map((_, index) => index)
    .filter((index) => !usedIds.includes(String(index)) && (categorySet.size === 0 || categorySet.has(QUESTIONS[index].category)))
  const pool = available.length > 0 ? available : QUESTIONS.map((_, index) => index).filter(index => categorySet.size === 0 || categorySet.has(QUESTIONS[index].category))
  return pool[crypto.randomInt(pool.length)]
}

function pickNumericQuestion(usedIds: string[], categories: string[] = []): typeof NUMERIC_QUESTIONS[number] {
  const selected = NUMERIC_QUESTIONS.filter(question => categories.length === 0 || ('category' in question && categories.includes(String(question.category))))
  const bank = selected.length ? selected : NUMERIC_QUESTIONS
  const available = bank.filter((question) => !usedIds.includes(question.id))
  const pool = available.length > 0 ? available : bank
  return pool[crypto.randomInt(pool.length)]
}

function shuffleOptions(question: StoredQuestion): { options: string[]; correctOption: number } {
  const options = question.answers.map((option) => ({ option, isCorrect: option === question.correct_answer }))
  for (let i = options.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1)
    ;[options[i], options[j]] = [options[j], options[i]]
  }
  return {
    options: options.map(({ option }) => option),
    correctOption: options.findIndex(({ isCorrect }) => isCorrect),
  }
}

function publicQuestion(question: StoredQuestion, index: number): { publicQuestion: PublicQuestion; correctOption: number } {
  const shuffled = shuffleOptions(question)
  return {
    publicQuestion: {
      id: String(index),
      category: question.category,
      type: question.type,
      prompt: question.question,
      options: shuffled.options,
    },
    correctOption: shuffled.correctOption,
  }
}

export class GameRoomStore {
  hasQuestions(): boolean { return QUESTIONS.length > 0 }
  private rooms = new Map<string, MultiplayerGameState>()
  private questionAnswers = new Map<string, number>()
  private supabase: SupabaseClient | null

  constructor() {
    const url = process.env.SUPABASE_URL
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY
    this.supabase = url && key ? createClient(url, key) : null
  }

  createRoom(host: TelegramUser, nickname?: string): { state: MultiplayerGameState; playerId: MultiplayerPlayerId } {
    let code = roomCode()
    while (this.rooms.has(code)) code = roomCode()
    const state: MultiplayerGameState = {
      roomId: crypto.randomUUID(),
      roomCode: code,
      status: 'waiting',
      phase: 'lobby',
      hostPlayerId: '',
      settings: { maxPlayers: ROOM_SIZE, arenaRadius: 1, categories: [] },
      players: [],
      arena: createArena(1),
      currentQuestion: null,
      usedQuestionIds: [],
      answers: {},
      answerTimes: {},
      scores: {},
      mcStats: {},
      activePlayerId: null,
      turnQueue: [],
      availableHexes: [],
      selectedAttack: null,
      roundResult: null,
      round: 0,
      battleRound: 0,
      timerEndsAt: null,
      updatedAt: Date.now(),
    }
    this.rooms.set(code, this.addPlayer(state, host, null, nickname))
    const room = this.rooms.get(code)!
    room.hostPlayerId = room.players[0].id
    void this.persist(room)
    return { state: room, playerId: room.hostPlayerId }
  }

  joinRoom(code: string, user: TelegramUser, socketId: string | null, nickname?: string): { state: MultiplayerGameState; playerId: MultiplayerPlayerId } {
    const room = this.rooms.get(code)
    if (!room) throw new Error('Комната не найдена')
    const existing = room.players.find((player) => player.telegramId === user.id)
    if (existing) {
      if (nickname && room.status === 'waiting') {
        existing.name = nickname
        existing.nickname = nickname
      }
      // A preliminary HTTP lookup must not remove the substitute before socket join.
      if (!socketId && room.status === 'playing') return {state: room, playerId: existing.id}
      existing.status = 'connected'
      existing.socketId = socketId
      existing.disconnectedAt = null
      room.players = room.players.filter((player) => player.botReplacementFor !== existing.id)
      room.updatedAt = Date.now()
      void this.persist(room)
      return { state: room, playerId: existing.id }
    }
    if (room.status !== 'waiting') throw new Error('Матч уже начался')
    if (room.players.filter((player) => !player.botReplacementFor).length >= room.settings.maxPlayers) {
      throw new Error('В комнате уже максимум игроков')
    }
    const next = this.addPlayer(room, user, socketId, nickname)
    next.updatedAt = Date.now()
    void this.persist(next)
    const player = next.players.find((candidate) => candidate.telegramId === user.id)
    if (!player) throw new Error('Игрок не найден в комнате')
    return { state: next, playerId: player.id }
  }

  getRoomById(roomId: string): MultiplayerGameState | undefined {
    return [...this.rooms.values()].find((room) => room.roomId === roomId)
  }

  updateSettings(roomId: string, playerId: string, settings: MultiplayerRoomSettings): MultiplayerGameState {
    const room = this.requireRoom(roomId)
    if (room.hostPlayerId !== playerId) throw new Error('Настройки может менять только создатель комнаты')
    if (room.status !== 'waiting') throw new Error('Настройки можно менять только до старта')
    const maxPlayers = settings.maxPlayers === 2 ? 2 : 3
    const arenaRadius = 1
    const categories = [...new Set(settings.categories.map((category) => category.trim()).filter(Boolean))]
    if (categories.length > 0 && !categories.some((category) => QUESTIONS.some((question) => question.category === category))) {
      throw new Error('В выбранных категориях нет вопросов')
    }
    if (room.players.filter((player) => !player.botReplacementFor).length > maxPlayers) throw new Error('В комнате уже больше игроков')
    room.settings = { maxPlayers, arenaRadius, categories }
    room.arena = createArena(arenaRadius)
    room.updatedAt = Date.now()
    void this.persist(room)
    return room
  }

  startGame(roomId: string, playerId?: string, introMs: number = PACING.intro): MultiplayerGameState {
    if (!QUESTIONS.length) throw new Error('Банк вопросов для игры с друзьями ещё не подключён.')
    const room = this.requireRoom(roomId)
    if (playerId && room.hostPlayerId !== playerId) throw new Error('Запускать игру может только создатель комнаты')
    if (room.status !== 'waiting') throw new Error('Матч уже запущен')
    if (room.players.filter((player) => !player.botReplacementFor).length < 2) throw new Error('Нужно минимум два игрока')
    room.arena = createArena(1)
    room.status = 'playing'
    if (introMs <= 0) return this.startExpansionRound(room)
    room.phase = 'intro'
    room.updatedAt = Date.now()
    room.timerEndsAt = room.updatedAt + introMs
    void this.persist(room)
    return room
  }

  finishIntro(roomId: string) {
    const room = this.requireRoom(roomId)
    if (room.phase !== 'intro' || !room.timerEndsAt || Date.now() < room.timerEndsAt) return room
    return this.startExpansionRound(room)
  }

  submitAnswer(roomId: string, playerId: string, answer: number): MultiplayerGameState {
    const room = this.requireRoom(roomId)
    if (room.status !== 'playing' || !room.timerEndsAt || Date.now() > room.timerEndsAt) {
      throw new Error('Время ответа истекло')
    }
    if (!['expansion', 'battle-warmup', 'battle-number', 'tiebreak'].includes(room.phase) || !expectedAnswerers(room).includes(playerId)) throw new Error('Сейчас вы не можете отвечать')
    if (!Number.isFinite(answer) || (room.currentQuestion?.type !== 'numeric' && (!Number.isInteger(answer) || answer < 0 || answer >= (room.currentQuestion?.options.length ?? 0)))) throw new Error('Некорректный ответ')
    if (room.answers[playerId] !== undefined) return room
    room.answers[playerId] = answer
    // Preserve receipt order even for two submissions in the same millisecond.
    room.answerTimes[playerId] = Math.max(Date.now(), ...Object.values(room.answerTimes).map(time => time + 1))
    if (expectedAnswerers(room).every((id) => room.answers[id] !== undefined)) {
      this.finishAnswering(room.roomId)
      return room
    }
    room.updatedAt = Date.now()
    void this.persist(room)
    return room
  }

  finishAnswering(roomId: string): MultiplayerGameState {
    const room = this.requireRoom(roomId)
    if (room.phase === 'tiebreak') {
      const correct = this.questionAnswers.get(roomId)!
      const quiz = room.tiebreak!.round === 1
      room.phase = 'tiebreak-review'
      room.roundResult = {
        ...(quiz ? { correctOption: correct } : { correctNumber: correct }),
        correctPlayerIds: room.tiebreak!.ids.filter(id => room.answers[id] === correct),
        exactBonusPlayerIds: [],
      }
      room.timerEndsAt = Date.now() + (quiz ? PACING.quizReview : PACING.numericReview)
      room.updatedAt = Date.now()
      void this.persist(room)
      return room
    }
    if (room.phase === 'expansion') return this.finishExpansionQuestion(room)
    if (room.phase === 'battle-warmup') return this.finishBattleWarmup(room)
    if (room.phase === 'battle-number') return this.finishBattleNumber(room)
    return room
  }

  automaticMove(room: MultiplayerGameState) {
    const id = room.activePlayerId
    if (!id || !['expansion-capture', 'battle-select'].includes(room.phase)) return
    const board = room.arena.map(cell => ({...cell, owner: cell.ownerId}))
    const target = strategicTarget(board, new Set(room.availableHexes), id, 0.65)
    if (!target) return
    if (room.phase === 'battle-select') this.chooseAttack(room.roomId, id, target.row, target.col)
    else this.selectHex(room.roomId, id, target.row, target.col)
  }

  pendingBots(room: MultiplayerGameState) {
    const ids = ['expansion-capture', 'battle-select'].includes(room.phase)
      ? [room.activePlayerId]
      : ['expansion', 'battle-warmup', 'battle-number', 'tiebreak'].includes(room.phase)
        ? expectedAnswerers(room).filter(id => room.answers[id] === undefined) : []
    return room.players.filter(p => p.status === 'disconnected' && ids.includes(p.id))
  }

  playBot(room: MultiplayerGameState, id: string) {
    if (!this.pendingBots(room).some(p => p.id === id)) return
    if (['expansion-capture', 'battle-select'].includes(room.phase)) return this.automaticMove(room)
    const correct = this.questionAnswers.get(room.roomId)
    const q = room.currentQuestion
    if (!q || correct === undefined || !room.timerEndsAt || Date.now() >= room.timerEndsAt) return
    const answer = q.type === 'numeric' ? botNumericGuess(correct, 0.65) : botQuizChoice(correct, 0.65, q.options.length)
    this.submitAnswer(room.roomId, id, answer)
  }

  selectHex(roomId: string, playerId: string, row: number, col: number): MultiplayerGameState {
    const room = this.requireRoom(roomId)
    const cell = room.arena.find((candidate) => candidate.row === row && candidate.col === col)
    if (!cell) throw new Error('Сота не найдена')
    if (room.phase !== 'expansion-capture') throw new Error('Сейчас нельзя выбирать соту')
    const targetKey = cellKey(row, col)
    if (!room.availableHexes.includes(targetKey)) throw new Error('Эта сота недоступна')
    if (room.turnQueue[0] !== playerId) throw new Error('Сейчас ход другого игрока')
    if (cell.ownerId) throw new Error('Сота уже занята')
    cell.ownerId = playerId
    room.scores = mapScores(room)
    room.turnQueue.shift()
    if (room.arena.filter(cell => !cell.ownerId).length === 1) {
      this.startLastCell(room)
    } else if (room.turnQueue.length === 0 || room.arena.every(cell => cell.ownerId)) {
      room.phase = 'expansion-between'
      room.activePlayerId = null
      room.availableHexes = []
      room.timerEndsAt = Date.now() + 2000
    } else this.advanceExpansionCapture(room)
    room.updatedAt = Date.now()
    void this.persist(room)
    return room
  }

  chooseAttack(roomId: string, playerId: string, row: number, col: number): MultiplayerGameState {
    const room = this.requireRoom(roomId)
    if (room.phase !== 'battle-select') throw new Error('Сейчас нельзя выбирать атаку')
    if (room.activePlayerId !== playerId) throw new Error('Сейчас ход другого игрока')
    const target = attackTargets(room.arena, playerId).find((cell) => cell.row === row && cell.col === col)
    if (!target) throw new Error('Эту соту нельзя атаковать')
    const index = pickQuestionIndex(room.usedQuestionIds, room.settings.categories)
    const question = publicQuestion(QUESTIONS[index], index)
    room.selectedAttack = { ...target }
    room.phase = 'battle-approach'
    room.availableHexes = []
    room.currentQuestion = question.publicQuestion
    room.usedQuestionIds.push(String(index))
    this.questionAnswers.set(room.roomId, question.correctOption)
    room.answers = {}
    room.answerTimes = {}
    room.roundResult = null
    room.timerEndsAt = Date.now() + PACING.approach
    room.updatedAt = Date.now()
    void this.persist(room)
    return room
  }

  markDisconnected(socketId: string): MultiplayerGameState | null {
    const room = [...this.rooms.values()].find((candidate) => candidate.players.some((player) => player.socketId === socketId))
    if (!room) return null
    const player = room.players.find((candidate) => candidate.socketId === socketId)
    if (!player) return null
    player.status = 'disconnected'
    player.socketId = null
    player.disconnectedAt = Date.now()
    if (room.status === 'playing') {
      room.players.push({
        ...player,
        id: crypto.randomUUID(),
        telegramId: null,
        name: `${player.name} Bot`,
        status: 'bot',
        socketId: null,
        botReplacementFor: player.id,
      })
    }
    room.updatedAt = Date.now()
    void this.persist(room)
    return room
  }

  private addPlayer(room: MultiplayerGameState, user: TelegramUser, socketId: string | null, nickname?: string): MultiplayerGameState {
    const index = room.players.filter((player) => !player.botReplacementFor).length
    room.players.push({
      id: crypto.randomUUID(),
      telegramId: user.id,
      name: nickname ?? user.first_name,
      nickname,
      color: PLAYER_COLORS[index] ?? '#765f4e',
      status: 'connected',
      socketId,
      joinedAt: Date.now(),
      disconnectedAt: null,
    })
    room.updatedAt = Date.now()
    room.scores = mapScores(room)
    room.mcStats = blankMcStats(room)
    return room
  }

  private startLastCell(room: MultiplayerGameState): void {
    const question = pickNumericQuestion(room.usedQuestionIds, room.settings.categories)
    room.phase = 'expansion'
    room.round += 1
    room.currentQuestion = { id: question.id, category: 'Последняя сота', type: 'numeric', prompt: question.prompt, options: [], unit: question.unit }
    room.usedQuestionIds.push(question.id)
    this.questionAnswers.set(room.roomId, question.answer)
    room.turnQueue = []
    room.activePlayerId = null
    room.availableHexes = []
    room.answers = {}
    room.answerTimes = {}
    room.roundResult = null
    room.timerEndsAt = Date.now() + ANSWER_MS
  }

  private finishExpansionQuestion(room: MultiplayerGameState): MultiplayerGameState {
    if (room.currentQuestion?.type === 'numeric') {
      const correct = this.questionAnswers.get(room.roomId)!
      const winner = lastCellWinner(playerIds(room), correct, room.answers, room.answerTimes)
      const last = room.arena.find(cell => !cell.ownerId)
      if (winner && last) last.ownerId = winner
      room.scores = mapScores(room)
      room.roundResult = { correctNumber: correct, numericWinnerId: winner, correctPlayerIds: [], exactBonusPlayerIds: [] }
      room.phase = 'expansion-review'
      room.timerEndsAt = Date.now() + PACING.numericReview
      room.updatedAt = Date.now()
      void this.persist(room)
      return room
    }
    const correct = this.questionAnswers.get(room.roomId)
    const correctPlayerIds = playerIds(room).filter((id) => room.answers[id] === correct)
    for (const id of playerIds(room)) {
      const stat = room.mcStats[id] ?? { correct: 0, total: 0 }
      room.mcStats[id] = { correct: stat.correct + (correctPlayerIds.includes(id) ? 1 : 0), total: stat.total + 1 }
    }
    room.turnQueue = correctPlayerIds.sort((left, right) => (room.answerTimes[left] ?? 0) - (room.answerTimes[right] ?? 0))
    room.roundResult = { correctOption: correct, correctPlayerIds, exactBonusPlayerIds: [] }
    room.phase = 'expansion-review'
    room.timerEndsAt = Date.now() + PACING.quizReview
    room.activePlayerId = null
    room.updatedAt = Date.now()
    void this.persist(room)
    return room
  }

  beginCapture(roomId: string): MultiplayerGameState {
    const room = this.requireRoom(roomId)
    if (room.phase !== 'expansion-review') return room
    this.advanceExpansionCapture(room)
    room.updatedAt = Date.now()
    void this.persist(room)
    return room
  }

  completeCapturePause(roomId: string): MultiplayerGameState {
    const room = this.requireRoom(roomId)
    if (room.phase !== 'expansion-between' || (room.timerEndsAt !== null && Date.now() < room.timerEndsAt)) return room
    room.timerEndsAt = null
    this.advanceExpansionCapture(room)
    room.updatedAt = Date.now()
    void this.persist(room)
    return room
  }

  private advanceExpansionCapture(room: MultiplayerGameState): void {
    if (room.arena.filter(cell => !cell.ownerId).length === 1) return this.startLastCell(room)
    while (room.turnQueue.length > 0) {
      const active = room.turnQueue[0]
      const available = availableCells(room.arena, active)
      if (available.length > 0) {
        room.phase = 'expansion-capture'
        room.activePlayerId = active
        room.availableHexes = available
        room.timerEndsAt = Date.now() + PACING.selection
        return
      }
      room.turnQueue.shift()
    }
    room.activePlayerId = null
    room.availableHexes = []
    if (room.arena.every((cell) => cell.ownerId)) {
      const attacker = firstAttacker(room)
      if (!attacker) {
        this.settleMatch(room)
        return
      }
      room.phase = 'battle-select'
      room.timerEndsAt = Date.now() + PACING.selection
      room.roundResult = null
      room.activePlayerId = attacker
      room.availableHexes = attackTargets(room.arena, attacker).map((cell) => cellKey(cell.row, cell.col))
      room.battleRound = 0
      return
    }
    this.startExpansionRound(room)
  }

  private startExpansionRound(room: MultiplayerGameState): MultiplayerGameState {
    const questionIndex = pickQuestionIndex(room.usedQuestionIds ?? [], room.settings.categories)
    const question = QUESTIONS[questionIndex]
    const nextQuestion = publicQuestion(question, questionIndex)
    room.status = 'playing'
    room.phase = 'expansion'
    room.round += 1
    room.currentQuestion = nextQuestion.publicQuestion
    room.usedQuestionIds = [...(room.usedQuestionIds ?? []), room.currentQuestion.id]
    room.answers = {}
    room.answerTimes = {}
    room.scores = mapScores(room)
    if (Object.keys(room.mcStats).length === 0) room.mcStats = blankMcStats(room)
    room.turnQueue = []
    room.availableHexes = []
    room.selectedAttack = null
    room.roundResult = null
    room.timerEndsAt = Date.now() + ANSWER_MS
    this.questionAnswers.set(room.roomId, nextQuestion.correctOption)
    room.updatedAt = Date.now()
    void this.persist(room)
    return room
  }

  private finishBattleNumber(room: MultiplayerGameState): MultiplayerGameState {
    if (!room.selectedAttack?.ownerId || !room.activePlayerId) return room
    const attacker = room.activePlayerId
    const defender = room.selectedAttack.ownerId
    const correct = this.questionAnswers.get(room.roomId)
    const result = numericDuel(typeof room.answers[attacker] === 'number' ? room.answers[attacker] as number : null, typeof room.answers[defender] === 'number' ? room.answers[defender] as number : null, Number(correct))
    if (result.replay) {
      room.phase = 'battle-review'
      room.roundResult = { correctPlayerIds: [], correctNumber: correct, exactBonusPlayerIds: [] }
      room.timerEndsAt = Date.now() + PACING.numericReview
      room.updatedAt = Date.now()
      void this.persist(room)
      return room
    }
    const winner = result.winner === 'attacker' ? attacker : result.winner === 'defender' ? defender : undefined
    if (winner === attacker) {
      const cell = room.arena.find(candidate => candidate.row === room.selectedAttack?.row && candidate.col === room.selectedAttack?.col)
      if (cell) cell.ownerId = attacker
    }
    room.roundResult = { correctPlayerIds: [], numericWinnerId: winner, correctNumber: correct, exactBonusPlayerIds: [] }
    return this.resolveBattle(room, winner)
  }

  private finishBattleWarmup(room: MultiplayerGameState): MultiplayerGameState {
    const correct = this.questionAnswers.get(room.roomId)
    const correctPlayerIds = expectedAnswerers(room).filter(id => room.answers[id] === correct)
    for (const id of expectedAnswerers(room)) {
      const stat = room.mcStats[id] ?? { correct: 0, total: 0 }
      room.mcStats[id] = { correct: stat.correct + Number(correctPlayerIds.includes(id)), total: stat.total + 1 }
    }
    room.roundResult = { correctOption: correct, correctPlayerIds, exactBonusPlayerIds: [] }
    room.phase = 'battle-review'
    room.timerEndsAt = Date.now() + PACING.quizReview
    room.updatedAt = Date.now()
    void this.persist(room)
    return room
  }

  private resolveBattle(room: MultiplayerGameState, winner?: string): MultiplayerGameState {
    room.roundResult = { ...room.roundResult!, battleWinnerId: winner }
    room.scores = mapScores(room)
    room.phase = 'battle-result'
    room.timerEndsAt = Date.now() + PACING.battleMap + (room.roundResult.correctNumber !== undefined ? PACING.numericReview : 0)
    room.updatedAt = Date.now()
    void this.persist(room)
    return room
  }

  advanceBattle(roomId: string): MultiplayerGameState {
    const room = this.requireRoom(roomId)
    if (!room.timerEndsAt || Date.now() < room.timerEndsAt) return room
    if (room.phase === 'tiebreak-review') {
      const tie = room.tiebreak!
      const ids = qualifiers(tie, room.answers, this.questionAnswers.get(roomId)!)
      if (ids.length === 1) finishRoom(room, ids[0])
      else this.startTiebreak(room, ids, tie.round + 1)
    } else if (room.phase === 'battle-approach') {
      room.phase = 'battle-warmup'
      room.timerEndsAt = Date.now() + ANSWER_MS
    } else if (room.phase === 'battle-review') {
      const attacker = room.activePlayerId!
      const defender = room.selectedAttack!.ownerId!
      const correctIds = room.roundResult!.correctPlayerIds
      const replay = room.roundResult!.correctNumber !== undefined
      if (replay || (correctIds.includes(attacker) && correctIds.includes(defender))) {
        const question = pickNumericQuestion(replay ? [room.currentQuestion!.id] : room.usedQuestionIds, room.settings.categories)
        room.currentQuestion = { id: question.id, category: replay ? 'Ничья · новая дуэль' : 'Числовая дуэль', type: 'numeric', prompt: question.prompt, options: [], unit: question.unit }
        room.usedQuestionIds.push(question.id)
        this.questionAnswers.set(room.roomId, question.answer)
        room.phase = 'battle-number'
        room.answers = {}
        room.answerTimes = {}
        room.roundResult = null
        room.timerEndsAt = Date.now() + ANSWER_MS
      } else {
        const winner = correctIds.includes(attacker) ? attacker : defender
        if (winner === attacker) {
          room.arena.find(cell => cell.row === room.selectedAttack!.row && cell.col === room.selectedAttack!.col)!.ownerId = attacker
        }
        return this.resolveBattle(room, winner)
      }
    } else if (room.phase === 'battle-result') return this.nextBattle(room)
    room.updatedAt = Date.now()
    void this.persist(room)
    return room
  }

  private settleMatch(room: MultiplayerGameState) {
    room.scores = mapScores(room)
    const ids = leaders(playerIds(room), room.scores)
    if (ids.length === 1) finishRoom(room, ids[0])
    else this.startTiebreak(room, ids, 1)
  }

  private startTiebreak(room: MultiplayerGameState, ids: string[], round: number) {
    room.phase = 'tiebreak'
    room.tiebreak = { ids, round }
    room.activePlayerId = null
    room.selectedAttack = null
    room.availableHexes = []
    room.answers = {}
    room.answerTimes = {}
    room.roundResult = null
    if (round === 1) {
      const i = pickQuestionIndex(room.usedQuestionIds, room.settings.categories)
      const question = publicQuestion(QUESTIONS[i], i)
      room.currentQuestion = question.publicQuestion
      this.questionAnswers.set(room.roomId, question.correctOption)
    } else {
      const q = pickNumericQuestion(room.usedQuestionIds, room.settings.categories)
      room.currentQuestion = { id: q.id, type: 'numeric', prompt: q.prompt, category: 'Решающий раунд', options: [], unit: q.unit }
      this.questionAnswers.set(room.roomId, q.answer)
    }
    room.usedQuestionIds.push(room.currentQuestion.id)
    room.timerEndsAt = Date.now() + ANSWER_MS
  }

  private nextBattle(room: MultiplayerGameState): MultiplayerGameState {
    const attacker = room.activePlayerId!
    room.battleRound += 1
    const maxBattleRounds = playerIds(room).length === 2 ? 8 : MAX_BATTLE_ROUNDS
    const ids = playerIds(room)
    const offset = ids.indexOf(attacker) + 1
    const next = room.battleRound < maxBattleRounds
      ? [...ids.slice(offset), ...ids.slice(0, offset)].find(id => attackTargets(room.arena, id).length > 0)
      : undefined
    if (!next) this.settleMatch(room)
    else {
      room.phase = 'battle-select'
      room.timerEndsAt = Date.now() + PACING.selection
      room.roundResult = null
      room.activePlayerId = next
      room.availableHexes = attackTargets(room.arena, next).map(cell => cellKey(cell.row, cell.col))
      room.selectedAttack = null
      room.currentQuestion = null
    }
    room.updatedAt = Date.now()
    void this.persist(room)
    return room
  }

  private requireRoom(roomId: string): MultiplayerGameState {
    const room = this.getRoomById(roomId)
    if (!room) throw new Error('Комната не найдена')
    return room
  }

  private async persist(room: MultiplayerGameState): Promise<void> {
    if (!this.supabase) return
    await this.supabase.from('rooms').upsert({ id: room.roomId, code: room.roomCode, status: room.status, updated_at: new Date(room.updatedAt).toISOString() })
    await this.supabase.from('game_states').upsert({ room_id: room.roomId, state: room, updated_at: new Date(room.updatedAt).toISOString() })
  }
}
