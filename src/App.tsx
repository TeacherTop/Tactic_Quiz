import { compareFinish, leaders, qualifiers, type Tiebreak } from '../shared/tiebreak'
import { CELL_POINTS, lastCellWinner, territoryScores } from '../shared/territories'
import { AttackDial } from './components/AttackDial'
import { PACING } from '../shared/pacing'
import { BadgeIcon, GameHeading } from './components/GameHeading'
import { Character } from './components/Character'
import { numericDuel } from '../shared/battleRules'
import { BotGameSettings } from './components/BotGameSettings'
import { BOT_SETTINGS_KEY, BOT_SKILL, parseBotSettings, botPlayerIds, arenaRadius, questionsForTopics, numericQuestionsForTopics, type BotSettings } from './game/botSettings'
import { useEffect, useReducer, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArenaGrid } from './components/ArenaGrid'
import { OnlineArenaGrid } from './components/OnlineArenaGrid'
import { PlayerDock } from './components/PlayerDock'
import { TimerRing } from './components/TimerRing'
import { LOCALIZED_QUIZ_QUESTIONS, LOCALIZED_NUMERIC_QUESTIONS } from './data/localizedQuestions'
import {
  captureCell,
  captureOpponentCell,
  cellKey,
  createArena,
  getAttackTargets,
  getAvailableCells,
} from './game/arena'
import { botAnswerDelayMs, botNumericGuess, botQuizChoice } from './game/bots'
import { emptyScores, pickRandom, QUIZ_TIME_MS } from './game/engine'
import { PLAYER_BY_ID, PLAYERS } from './game/players'
import type { ArenaCell, NumericQuestion, PlayerId, QuizQuestion } from './game/types'
import { useQuestionLayout } from './hooks/useQuestionLayout'
import { useCountdown } from './hooks/useCountdown'
import { useTelegramControls } from './hooks/useTelegramControls'
import { ANIMATION_TIMINGS, useGameTimeline } from './hooks/useGameTimeline'
import { connectMultiplayerSocket, createMultiplayerRoom, joinMultiplayerRoom, type MultiplayerSocket } from './multiplayer/client'
import { getInviteRoomCode, shareTelegramInvite } from './telegram'
import type { MultiplayerGameState, MultiplayerRoomSettings } from '../shared/multiplayer'
import './styles.css'
import './parchment.css'
import './records.css'
import './nova.css'

type Phase = 'home' | 'expansion' | 'expansion-review' | 'expansion-capture' | 'expansion-between' | 'expansion-final' | 'battle-select' | 'battle-approach' | 'battle-result' | 'battle-warmup' | 'battle-number' | 'tiebreak' | 'tiebreak-review' | 'results'
const MAX_BATTLE_ROUNDS = 9
const DUEL_BATTLE_ROUNDS = 8
const ANNOUNCEMENT_MS = 4500

const BOT_FALLBACK_BUFFER_MS = 500
const PLAYER_IDS: PlayerId[] = ['you', 'alex', 'marina']
type Answers = Record<PlayerId, number | null>
type RoundResult =
  | { kind: 'quiz'; question: QuizQuestion; answers: Answers; participants?: PlayerId[] }
  | { kind: 'numeric'; lastWinner?: string | null; question: NumericQuestion; answers: Record<PlayerId, number | null>; participants?: PlayerId[] }

type PveStats = {
  games: number
  wins: number
  mcCorrect: number
  mcAnswered: number
  numericDeviationTotal: number
  numericAnswered: number
}

const STATS_STORAGE_KEY = 'strategi-quiz-pve-stats'
const HISTORY_STORAGE_KEY = 'strategi-quiz-pve-history'
const HISTORY_LIMIT = 30
const BOT_TOPICS = [...new Set([...LOCALIZED_QUIZ_QUESTIONS, ...LOCALIZED_NUMERIC_QUESTIONS].map(q => q.category ?? 'Общие знания'))].sort((a, b) => a.localeCompare(b, 'ru'))
function readBotSettings(): BotSettings {
  try { return parseBotSettings(localStorage.getItem(BOT_SETTINGS_KEY), BOT_TOPICS) } catch { return parseBotSettings(null, BOT_TOPICS) }
}

type PveHistoryPlayer = {
  id: PlayerId
  name: string
  score: number
  territories: number
  mcCorrect: number
  mcTotal: number
}

type PveHistoryEntry = {
  id: string
  finishedAt: string
  mode: 'duel' | 'trio'
  difficulty: BotSettings['difficulty']
  arenaSize: BotSettings['arenaSize']
  categories: string[]
  winnerId: PlayerId
  winnerName: string
  playerPlace: number
  rounds: {
    expansion: number
    battle: number
  }
  player: {
    score: number
    territories: number
    mcCorrect: number
    mcTotal: number
    numericAnswered: number
    averageNumericError: number | null
  }
  players: PveHistoryPlayer[]
}

type Match = {
  tiebreak?: Tiebreak<PlayerId> & { answers: Answers }
  winnerId?: PlayerId
  settings: BotSettings
  playerIds: PlayerId[]
  questions: QuizQuestion[]
  numericQuestions: NumericQuestion[]
  scores: Record<PlayerId, number>
  mcStats: Record<PlayerId, { correct: number; total: number }>
  arena: ArenaCell[]
  lastCapturedKey: string | null
  usedQuizQuestionIds: string[]
  usedNumericQuestionIds: string[]
  expansionQuestion: QuizQuestion
  expansionAnswers: Answers
  expansionAnsweredAt: Record<PlayerId, number | null>
  expansionQueue: PlayerId[]
  expansionRound: number
  pendingCapture: PlayerId | null
  captureIndex: number
  battleRound: number
  attacker: PlayerId
  defender: PlayerId | null
  target: ArenaCell | null
  warmupQuestion: QuizQuestion
  warmupAnswers: Answers
  numericQuestion: NumericQuestion
  numericAnswers: Record<PlayerId, number | null>
  finalQuestion: NumericQuestion
  finalAnswers: Record<PlayerId, number | null>
  finalAnsweredAt: Record<PlayerId, number | null>
  pveStats: Omit<PveStats, 'games' | 'wins'>
}

type State = { phase: Phase; match: Match | null; completedRoundResult: RoundResult | null }

type Action =
  | { type: 'answer-tie'; id: PlayerId; value: number }
  | { type: 'finish-tie' }
  | { type: 'advance-tie' }
  | { type: 'finish-battle-approach' }
  | { type: 'finish-battle-result' }
  | { type: 'start'; settings: BotSettings; questions: QuizQuestion[] }
  | { type: 'exit' }
  | { type: 'answer-expansion'; id: PlayerId; pick: number | null; answeredAt: number }
  | { type: 'finish-expansion' }
  | { type: 'finish-expansion-review' }
  | { type: 'finish-expansion-between' }
  | { type: 'capture-expansion'; row: number; col: number }
  | { type: 'answer-final'; id: PlayerId; value: number | null; answeredAt: number }
  | { type: 'finish-final' }
  | { type: 'select-attack'; row: number; col: number }
  | { type: 'answer-warmup'; id: PlayerId; pick: number | null }
  | { type: 'finish-warmup' }
  | { type: 'answer-number'; id: PlayerId; value: number | null }
  | { type: 'finish-number' }

function blankAnswers(): Answers {
  return { you: null, alex: null, marina: null }
}

function blankMcStats(): Record<PlayerId, { correct: number; total: number }> {
  return {
    you: { correct: 0, total: 0 },
    alex: { correct: 0, total: 0 },
    marina: { correct: 0, total: 0 },
  }
}

function blankAnswerTimes(): Record<PlayerId, number | null> {
  return { you: null, alex: null, marina: null }
}

function emptyPveStats(): PveStats {
  return { games: 0, wins: 0, mcCorrect: 0, mcAnswered: 0, numericDeviationTotal: 0, numericAnswered: 0 }
}

function readPveStats(): PveStats {
  try {
    const raw = localStorage.getItem(STATS_STORAGE_KEY)
    if (!raw) return emptyPveStats()
    return { ...emptyPveStats(), ...JSON.parse(raw) }
  } catch {
    return emptyPveStats()
  }
}

function savePveStats(stats: PveStats): void {
  try {
    localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(stats))
  } catch {
    // Local storage can be unavailable in private browsing; gameplay should continue.
  }
}

function readPveHistory(): PveHistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(isPveHistoryEntry) : []
  } catch {
    return []
  }
}

function savePveHistory(history: PveHistoryEntry[]): void {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history.slice(0, HISTORY_LIMIT)))
  } catch {
    // History is a convenience layer; stats and gameplay should keep working without storage.
  }
}

function isPveHistoryEntry(value: unknown): value is PveHistoryEntry {
  if (!value || typeof value !== 'object') return false
  const entry = value as Partial<PveHistoryEntry>
  return typeof entry.id === 'string'
    && typeof entry.finishedAt === 'string'
    && typeof entry.winnerName === 'string'
    && typeof entry.playerPlace === 'number'
    && Array.isArray(entry.players)
}

function randomIndex(length: number): number {
  if (length <= 0) return 0
  const cryptoApi = globalThis.crypto
  if (cryptoApi?.getRandomValues) {
    const max = Math.floor(0x100000000 / length) * length
    const value = new Uint32Array(1)
    do {
      cryptoApi.getRandomValues(value)
    } while (value[0] >= max)
    return value[0] % length
  }
  return Math.floor(Math.random() * length)
}

function maxBattleRoundsFor(match: Match): number {
  return match.playerIds.length === 2 ? DUEL_BATTLE_ROUNDS : MAX_BATTLE_ROUNDS
}

function allAnswered(answers: Answers, ids: PlayerId[]): boolean {
  return ids.every((id) => answers[id] !== null)
}

function recordMcAnswer(
  stats: Match['mcStats'],
  playerId: PlayerId,
  correct: boolean,
): Match['mcStats'] {
  return {
    ...stats,
    [playerId]: {
      correct: stats[playerId].correct + (correct ? 1 : 0),
      total: stats[playerId].total + 1,
    },
  }
}

function isExactNumericHit(value: number, answer: number): boolean {
  return Math.abs(value - answer) === 0
}

function playerAccuracyLabel(correct: number, total: number): string {
  return total ? `${Math.round((correct / total) * 100)}%` : '—'
}

function difficultyLabel(difficulty: BotSettings['difficulty']): string {
  return difficulty === 'easy' ? 'Легко' : difficulty === 'hard' ? 'Сложно' : 'Средне'
}

function arenaSizeLabel(size: BotSettings['arenaSize']): string {
  return `${size} сот`
}

function historyEntryFromMatch(match: Match): PveHistoryEntry {
  const players = match.playerIds.map((id) => ({
    id,
    name: PLAYER_BY_ID[id].name,
    score: match.scores[id],
    territories: match.arena.filter((cell) => cell.owner === id).length,
    mcCorrect: match.mcStats[id].correct,
    mcTotal: match.mcStats[id].total,
  })).sort((a, b) => compareFinish(a.id, b.id, a.score, b.score, match.winnerId))
  const winner = players[0] ?? {
    id: 'you' as PlayerId,
    name: PLAYER_BY_ID.you.name,
    score: 0,
    territories: 0,
    mcCorrect: 0,
    mcTotal: 0,
  }
  const player = players.find((item) => item.id === 'you') ?? winner

  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    finishedAt: new Date().toISOString(),
    mode: match.playerIds.length > 2 ? 'trio' : 'duel',
    difficulty: match.settings.difficulty,
    arenaSize: match.settings.arenaSize,
    categories: match.settings.categories.slice(0, 3),
    winnerId: winner.id,
    winnerName: winner.name,
    playerPlace: 1 + players.filter(p => p.score > player.score || (p.score === player.score && p.id === winner.id && p.id !== 'you')).length,
    rounds: {
      expansion: match.expansionRound,
      battle: match.battleRound,
    },
    player: {
      score: player.score,
      territories: player.territories,
      mcCorrect: player.mcCorrect,
      mcTotal: player.mcTotal,
      numericAnswered: match.pveStats.numericAnswered,
      averageNumericError: match.pveStats.numericAnswered
        ? Math.round(match.pveStats.numericDeviationTotal / match.pveStats.numericAnswered)
        : null,
    },
    players,
  }
}

function nextAttacker(arena: ArenaCell[], ids: PlayerId[], startIndex = 0): PlayerId | null {
  for (let offset = 0; offset < ids.length; offset += 1) {
    const id = ids[(startIndex + offset) % ids.length]
    if (getAttackTargets(arena, id).length > 0) return id
  }
  return null
}

function shuffleQuizOptions(question: QuizQuestion): QuizQuestion {
  const options = question.options.map((option, index) => ({ option, isCorrect: index === question.correctIndex }))
  for (let i = options.length - 1; i > 0; i -= 1) {
    const j = randomIndex(i + 1)
    ;[options[i], options[j]] = [options[j], options[i]]
  }
  return {
    ...question,
    options: options.map(({ option }) => option) as [string, string, string, string],
    correctIndex: options.findIndex(({ isCorrect }) => isCorrect) as 0 | 1 | 2 | 3,
  }
}

function pickUnusedQuizQuestion(usedIds: string[], bank: QuizQuestion[]): QuizQuestion {
  const unused = bank.filter((question) => !usedIds.includes(question.id))
  const available = unused.length ? unused : bank
  return shuffleQuizOptions(available[randomIndex(available.length)])
}

function pickUnusedNumericQuestion(usedIds: string[], bank: NumericQuestion[]): NumericQuestion {
  const unused = bank.filter((question) => !usedIds.includes(question.id))
  const available = unused.length ? unused : bank
  return available[randomIndex(available.length)]
}

function makeMatch(settings: BotSettings, questions: QuizQuestion[]): Match {
  const playerIds = botPlayerIds(settings)
  const suppliedNumeric = LOCALIZED_NUMERIC_QUESTIONS.filter(q => settings.categories.includes(q.category))
  const derivedNumeric = numericQuestionsForTopics(questions)
  const numericQuestions = suppliedNumeric.length ? suppliedNumeric : derivedNumeric.length ? derivedNumeric : LOCALIZED_NUMERIC_QUESTIONS
  const expansionQuestion = pickUnusedQuizQuestion([], questions)
  const warmupQuestion = pickUnusedQuizQuestion([expansionQuestion.id], questions)
  const numericQuestion = numericQuestions.length ? pickUnusedNumericQuestion([], numericQuestions) : { id: 'unused', prompt: '', answer: 0 }

  return {
    settings, playerIds, questions, numericQuestions,
    scores: emptyScores(),
    mcStats: blankMcStats(),
    arena: createArena(arenaRadius(settings.arenaSize), playerIds),
    lastCapturedKey: null,
    usedQuizQuestionIds: [expansionQuestion.id, warmupQuestion.id],
    usedNumericQuestionIds: [numericQuestion.id],
    expansionQuestion,
    expansionAnswers: blankAnswers(),
    expansionAnsweredAt: blankAnswerTimes(),
    expansionQueue: [],
    expansionRound: 1,
    pendingCapture: null,
    captureIndex: 0,
    battleRound: 0,
    attacker: 'you',
    defender: null,
    target: null,
    warmupQuestion,
    warmupAnswers: blankAnswers(),
    numericQuestion,
    numericAnswers: blankAnswers(),
    finalQuestion: numericQuestion,
    finalAnswers: blankAnswers(),
    finalAnsweredAt: blankAnswerTimes(),
    pveStats: { mcCorrect: 0, mcAnswered: 0, numericDeviationTotal: 0, numericAnswered: 0 },
  }
}

function beginBattle(match: Match): State {
  const attacker = nextAttacker(match.arena, match.playerIds)
  if (!attacker) return settleMatch(match)
  return { phase: 'battle-select', match: { ...match, attacker, battleRound: 0 }, completedRoundResult: null }
}

function beginFinalExpansion(match: Match): State {
  if (!match.numericQuestions.length) return beginNextExpansion(match)
  const finalQuestion = pickUnusedNumericQuestion(match.usedNumericQuestionIds, match.numericQuestions)
  return {
    phase: 'expansion-final',
    match: {
      ...match,
      finalQuestion,
      expansionRound: match.expansionRound + 1,
      pendingCapture: null,
      expansionQueue: [],
      usedNumericQuestionIds: [...match.usedNumericQuestionIds, finalQuestion.id],
      finalAnswers: blankAnswers(),
      finalAnsweredAt: blankAnswerTimes(),
    },
    completedRoundResult: null,
  }
}

function beginNextExpansion(match: Match): State {
  const expansionQuestion = pickUnusedQuizQuestion(match.usedQuizQuestionIds, match.questions)
  return {
    phase: 'expansion',
    match: {
      ...match,
      expansionQuestion,
      usedQuizQuestionIds: [...match.usedQuizQuestionIds, expansionQuestion.id],
      expansionAnswers: blankAnswers(),
      expansionAnsweredAt: blankAnswerTimes(),
      expansionQueue: [],
      expansionRound: match.expansionRound + 1,
      captureIndex: 0,
      pendingCapture: null,
    },
    completedRoundResult: null,
  }
}

function advanceCaptureQueue(match: Match): State {
  if (match.arena.filter(cell => !cell.owner).length === 1) return beginFinalExpansion(match)

  let arena = match.arena
  let captureIndex = match.captureIndex
  let lastCapturedKey = match.lastCapturedKey
  while (captureIndex < match.expansionQueue.length) {

    const id = match.expansionQueue[captureIndex]
    const available = getAvailableCells(arena, id)
    if (available.size > 0) {
      return {
        phase: 'expansion-capture',
        match: { ...match, arena, captureIndex, pendingCapture: id, lastCapturedKey },
        completedRoundResult: null,
      }
    }
    captureIndex += 1

  }
  const progressed = { ...match, arena, captureIndex, pendingCapture: null, lastCapturedKey }

  if (arena.every((cell) => cell.owner)) return beginBattle(progressed)
  return {
    phase: 'expansion-between',
    match: progressed,
    completedRoundResult: null,
  }
}

function resolveFinalExpansion(match: Match): State {
  const winner = lastCellWinner(match.playerIds, match.finalQuestion.answer, match.finalAnswers, match.finalAnsweredAt)
  const completedRoundResult: RoundResult = {
    kind: 'numeric', question: match.finalQuestion, answers: match.finalAnswers,
    participants: match.playerIds, lastWinner: winner ?? null,
  }
  if (!winner) return { ...beginFinalExpansion(match), completedRoundResult }
  const last = match.arena.find(cell => !cell.owner)!
  const arena = match.arena.map(cell => cell === last ? { ...cell, owner: winner } : cell)
  return { ...beginBattle({ ...match, arena, lastCapturedKey: cellKey(last.row, last.col) }), completedRoundResult }
}

function resolveExpansion(match: Match): State {
  const completedRoundResult: RoundResult = { kind: 'quiz', question: match.expansionQuestion, answers: match.expansionAnswers, participants: match.playerIds }
  return {
    phase: 'expansion-review',
    match: { ...match, captureIndex: 0, pendingCapture: null, lastCapturedKey: null },
    completedRoundResult,
  }
}

function startNextBattle(match: Match): State {
  return { phase: 'battle-result', match, completedRoundResult: null }
}

function settleMatch(match: Match): State {
  const scores = territoryScores(PLAYER_IDS, match.arena.map(cell => cell.owner))
  return startTiebreak({ ...match, scores }, leaders(match.playerIds, scores), 1)
}

function startTiebreak(match: Match, ids: PlayerId[], round: number): State {
  if (ids.length === 1) return { phase: 'results', match: { ...match, winnerId: ids[0] }, completedRoundResult: null }
  const next = { ...match, target: null, defender: null, tiebreak: { ids, round, answers: blankAnswers() } }
  if (round === 1) {
    next.warmupQuestion = pickUnusedQuizQuestion(match.usedQuizQuestionIds, match.questions)
    next.usedQuizQuestionIds = [...match.usedQuizQuestionIds, next.warmupQuestion.id]
  } else {
    next.numericQuestion = pickUnusedNumericQuestion(match.usedNumericQuestionIds, match.numericQuestions)
    next.usedNumericQuestionIds = [...match.usedNumericQuestionIds, next.numericQuestion.id]
  }
  return { phase: 'tiebreak', match: next, completedRoundResult: null }
}

function reviewTiebreak(match: Match): State {
  const { ids: participants, round, answers } = match.tiebreak!
  const completedRoundResult: RoundResult = round === 1
    ? { kind: 'quiz', question: match.warmupQuestion, participants, answers }
    : { kind: 'numeric', question: match.numericQuestion, participants, answers }
  return { phase: 'tiebreak-review', match, completedRoundResult }
}

function finishBattleResult(match: Match): State {
  const nextRound = match.battleRound + 1
  const maxBattleRounds = maxBattleRoundsFor(match)
  if (nextRound >= maxBattleRounds) return settleMatch({ ...match, battleRound: nextRound })
  const attacker = nextAttacker(match.arena, match.playerIds, (match.playerIds.indexOf(match.attacker) + 1) % match.playerIds.length)
  if (!attacker) return settleMatch({ ...match, battleRound: nextRound })
  return {
    phase: 'battle-select',
    match: { ...match, battleRound: nextRound, attacker, defender: null, target: null },
    completedRoundResult: null,
  }
}

function resolveWarmup(match: Match): State {
  const completedRoundResult: RoundResult = { kind: 'quiz', question: match.warmupQuestion, answers: match.warmupAnswers }
  const attackerCorrect = match.warmupAnswers[match.attacker] === match.warmupQuestion.correctIndex
  const defenderCorrect = match.defender !== null
    && match.warmupAnswers[match.defender] === match.warmupQuestion.correctIndex
  if (!match.defender || !match.target || !attackerCorrect) return { ...startNextBattle(match), completedRoundResult }
  if (!defenderCorrect) {
    const arena = captureOpponentCell(match.arena, match.attacker, match.target.row, match.target.col)
    return { ...startNextBattle({ ...match, arena, lastCapturedKey: cellKey(match.target.row, match.target.col) }), completedRoundResult }
  }
  if (!match.numericQuestions.length) return { ...startNextBattle(match), completedRoundResult }
  const numericQuestion = pickUnusedNumericQuestion(match.usedNumericQuestionIds, match.numericQuestions)
  return {
    phase: 'battle-number',
    match: {
      ...match,
      numericQuestion,
      usedNumericQuestionIds: [...match.usedNumericQuestionIds, numericQuestion.id],
      numericAnswers: blankAnswers(),
    },
    completedRoundResult,
  }
}

function resolveNumber(match: Match): State {
  const completedRoundResult: RoundResult = {
    kind: 'numeric',
    question: match.numericQuestion,
    answers: match.numericAnswers,
    participants: match.defender ? [match.attacker, match.defender] : [match.attacker],
  }
  if (!match.defender || !match.target) return { ...startNextBattle(match), completedRoundResult }
  const attackerAnswer = match.numericAnswers[match.attacker]
  const defenderAnswer = match.numericAnswers[match.defender]
  const decision = numericDuel(attackerAnswer, defenderAnswer, match.numericQuestion.answer)
  if (decision.replay) {
    const alternatives = match.numericQuestions.filter(question => question.id !== match.numericQuestion.id)
    const pool = alternatives.length ? alternatives : LOCALIZED_NUMERIC_QUESTIONS.filter(question => question.id !== match.numericQuestion.id)
    const numericQuestion = pickUnusedNumericQuestion(match.usedNumericQuestionIds, pool.length ? pool : match.numericQuestions)
    return { phase: 'battle-number', match: { ...match, numericQuestion, numericAnswers: blankAnswers(), usedNumericQuestionIds: [...match.usedNumericQuestionIds, numericQuestion.id] }, completedRoundResult }
  }
  let arena = match.arena
  if (decision.winner === 'attacker') {
    arena = captureOpponentCell(arena, match.attacker, match.target.row, match.target.col)
  }
  return { ...startNextBattle({ ...match, arena, lastCapturedKey: arena === match.arena ? null : cellKey(match.target.row, match.target.col) }), completedRoundResult }
}

export function reducer(state: State, action: Action): State {
  const next = advanceMatch(state, action)
  if (!next.match || next.match.arena === state.match?.arena) return next
  const scores = territoryScores(PLAYER_IDS, next.match.arena.map(cell => cell.owner))
  return { ...next, match: { ...next.match, scores } }
}

function advanceMatch(state: State, action: Action): State {
  const match = state.match
  switch (action.type) {
    case 'answer-tie': {
      const tie = match?.tiebreak
      if (!match || !tie || state.phase !== 'tiebreak' || !tie.ids.includes(action.id) || tie.answers[action.id] !== null) return state
      const answers = { ...tie.answers, [action.id]: action.value }
      const next = { ...match, tiebreak: { ...tie, answers } }
      return allAnswered(answers, tie.ids) ? reviewTiebreak(next) : { ...state, match: next }
    }
    case 'finish-tie': return match && state.phase === 'tiebreak' ? reviewTiebreak(match) : state
    case 'advance-tie': {
      const tie = match?.tiebreak
      if (!match || !tie || state.phase !== 'tiebreak-review') return state
      const target = tie.round === 1 ? match.warmupQuestion.correctIndex : match.numericQuestion.answer
      return startTiebreak(match, qualifiers(tie, tie.answers, target), tie.round + 1)
    }
    case 'start': return { phase: 'expansion', match: makeMatch(action.settings, action.questions), completedRoundResult: null }
    case 'exit': return { phase: 'home', match: null, completedRoundResult: null }
    case 'answer-expansion': {
      if (!match || state.phase !== 'expansion' || match.expansionAnswers[action.id] !== null) return state
      const isCorrect = action.pick === match.expansionQuestion.correctIndex
      const next = {
        ...match,
        expansionAnswers: { ...match.expansionAnswers, [action.id]: action.pick },
        expansionAnsweredAt: { ...match.expansionAnsweredAt, [action.id]: action.answeredAt },
        expansionQueue: isCorrect ? [...match.expansionQueue, action.id] : match.expansionQueue,
        mcStats: recordMcAnswer(match.mcStats, action.id, isCorrect),
        pveStats: action.id === 'you'
          ? { ...match.pveStats, mcCorrect: match.pveStats.mcCorrect + (isCorrect ? 1 : 0), mcAnswered: match.pveStats.mcAnswered + 1 }
          : match.pveStats,
      }
      return { ...state, match: next }
    }
    case 'finish-expansion':
      return match && state.phase === 'expansion' ? resolveExpansion(match) : state
    case 'finish-expansion-review':
      return match && (state.phase === 'expansion-review' || state.phase === 'expansion-capture') ? advanceCaptureQueue(match) : state
    case 'finish-expansion-between':
      return match && state.phase === 'expansion-between' ? beginNextExpansion(match) : state
    case 'capture-expansion': {
      if (!match || state.phase !== 'expansion-capture' || !match.pendingCapture) return state
      const arena = captureCell(match.arena, match.pendingCapture, action.row, action.col)
      if (arena === match.arena) return state
      return {
        phase: 'expansion-capture',
        match: {
          ...match,
          arena,
          captureIndex: match.captureIndex + 1,
          pendingCapture: null,
          lastCapturedKey: cellKey(action.row, action.col),
        },
        completedRoundResult: null,
      }
    }
    case 'answer-final': {
      if (!match || state.phase !== 'expansion-final' || match.finalAnswers[action.id] !== null) return state
      const next = {
        ...match,
        finalAnswers: { ...match.finalAnswers, [action.id]: action.value },
        finalAnsweredAt: { ...match.finalAnsweredAt, [action.id]: action.answeredAt },
        pveStats: action.id === 'you' && action.value !== null
          ? { ...match.pveStats, numericDeviationTotal: match.pveStats.numericDeviationTotal + Math.abs(action.value - match.finalQuestion.answer), numericAnswered: match.pveStats.numericAnswered + 1 }
          : match.pveStats,
      }
      return allAnswered(next.finalAnswers, next.playerIds) ? resolveFinalExpansion(next) : { ...state, match: next }
    }
    case 'finish-final':
      return match && state.phase === 'expansion-final' ? resolveFinalExpansion(match) : state
    case 'select-attack': {
      if (!match || state.phase !== 'battle-select') return state
      const target = getAttackTargets(match.arena, match.attacker).find((cell) => cell.row === action.row && cell.col === action.col)
      if (!target || !target.owner) return state
      const warmupQuestion = pickUnusedQuizQuestion(match.usedQuizQuestionIds, match.questions)
      return {
        phase: 'battle-approach',
        match: {
          ...match,
          target,
          defender: target.owner,
          warmupQuestion,
          usedQuizQuestionIds: [...match.usedQuizQuestionIds, warmupQuestion.id],
          warmupAnswers: blankAnswers(),
        },
        completedRoundResult: null,
      }
    }
    case 'finish-battle-approach': return match && state.phase === 'battle-approach' ? { ...state, phase: 'battle-warmup' } : state
    case 'finish-battle-result': return match && state.phase === 'battle-result' ? finishBattleResult(match) : state
    case 'answer-warmup': {
      if (!match || state.phase !== 'battle-warmup' || ![match.attacker, match.defender].includes(action.id) || match.warmupAnswers[action.id] !== null) return state
      const isCorrect = action.pick === match.warmupQuestion.correctIndex
      const next = {
        ...match,
        warmupAnswers: { ...match.warmupAnswers, [action.id]: action.pick },
        mcStats: recordMcAnswer(match.mcStats, action.id, isCorrect),
        pveStats: action.id === 'you'
          ? { ...match.pveStats, mcCorrect: match.pveStats.mcCorrect + (isCorrect ? 1 : 0), mcAnswered: match.pveStats.mcAnswered + 1 }
          : match.pveStats,
      }
      return match.defender && next.warmupAnswers[match.attacker] !== null && next.warmupAnswers[match.defender] !== null
        ? resolveWarmup(next)
        : { ...state, match: next }
    }
    case 'finish-warmup': return match && state.phase === 'battle-warmup' ? resolveWarmup(match) : state
    case 'answer-number': {
      if (!match || state.phase !== 'battle-number' || ![match.attacker, match.defender].includes(action.id) || match.numericAnswers[action.id] !== null) return state
      const next = {
        ...match,
        numericAnswers: { ...match.numericAnswers, [action.id]: action.value },
        pveStats: action.id === 'you' && action.value !== null
          ? { ...match.pveStats, numericDeviationTotal: match.pveStats.numericDeviationTotal + Math.abs(action.value - match.numericQuestion.answer), numericAnswered: match.pveStats.numericAnswered + 1 }
          : match.pveStats,
      }
      return match.defender && next.numericAnswers[match.attacker] !== null && next.numericAnswers[match.defender] !== null
        ? resolveNumber(next)
        : { ...state, match: next }
    }
    case 'finish-number': return match && state.phase === 'battle-number' ? resolveNumber(match) : state
    default: return state
  }
}

export default function App() {
  useQuestionLayout()
  const [state, dispatch] = useReducer(reducer, { phase: 'home', match: null, completedRoundResult: null })
  const [menuNotice] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [paused, setPaused] = useState(false)
  const [announcedKey, setAnnouncedKey] = useState('')
  const [reviewedResult, setReviewedResult] = useState<RoundResult | null>(null)
  const [homeScreen, setHomeScreen] = useState<'menu' | 'stats' | 'ranked' | 'friends' | 'history' | 'bot-settings'>(() => getInviteRoomCode() ? 'friends' : 'menu')
  const recordedMatch = useRef(false)
  const { phase, match, completedRoundResult } = state
  const [botSettings, setBotSettings] = useState(readBotSettings)
  const updateBotSettings = (next: BotSettings) => {
    setBotSettings(next)
    try { localStorage.setItem(BOT_SETTINGS_KEY, JSON.stringify(next)) } catch { /* Settings remain usable without storage. */ }
  }
  const startMatch = () => {
    const questions = questionsForTopics(LOCALIZED_QUIZ_QUESTIONS, botSettings.categories)
    if (!questions.length) return
    updateBotSettings(botSettings)
    setSettingsOpen(false); setHomeScreen('menu'); setPaused(false); setAnnouncedKey('')
    recordedMatch.current = false
    dispatch({ type: 'start', settings: { ...botSettings, categories: [...botSettings.categories] }, questions })
  }
  const openBotSettings = () => { setBotSettings(readBotSettings()); setHomeScreen('bot-settings') }

  const exitGame = () => { setSettingsOpen(false); setPaused(false); dispatch({ type: 'exit' }) }
  useTelegramControls(() => { setHomeScreen('menu'); exitGame() }, null, homeScreen !== 'friends' && (phase !== 'home' || homeScreen !== 'menu'))
  const questionPhase = phase === 'tiebreak' || phase === 'expansion' || phase === 'expansion-final' || phase === 'battle-warmup' || phase === 'battle-number'
  const expansionAllAnswered = match ? allAnswered(match.expansionAnswers, match.playerIds) : false
  const completedRoundKey = completedRoundResult && phase === 'expansion-review' && match
    ? `${match.expansionRound}-${completedRoundResult.kind}`
    : null
  const timeline = useGameTimeline({
    phase,
    round: match?.expansionRound ?? 0,
    allAnswered: expansionAllAnswered,
    completedRoundKey,
    pendingCapture: match?.pendingCapture ?? null,
    lastCapturedKey: match?.lastCapturedKey ?? null,
    paused,
    onFinishExpansion: () => dispatch({ type: 'finish-expansion' }),
    onFinishExpansionReview: () => dispatch({ type: 'finish-expansion-review' }),
    onFinishExpansionBetween: () => dispatch({ type: 'finish-expansion-between' }),
    onBotCapture: () => {
      if (!match?.pendingCapture) return
      const key = [...getAvailableCells(match.arena, match.pendingCapture)][0]
      if (!key) return
      const [row, col] = key.split(':').map(Number)
      dispatch({ type: 'capture-expansion', row, col })
    },
  })
  const shouldAnnounce = questionPhase && phase !== 'expansion' && Boolean(match)
  const roundResult = phase !== 'expansion-review' && completedRoundResult !== reviewedResult ? completedRoundResult : null
  const timedPhase = (phase === 'expansion' ? timeline.questionAcceptsAnswers : questionPhase) && !roundResult
  const announcementKey = match ? `${phase}-${match.expansionRound}-${match.battleRound}-${match.target?.row ?? ''}-${match.target?.col ?? ''}-${match.usedNumericQuestionIds.length}` : 'home'
  const announcement = shouldAnnounce && !roundResult && announcedKey !== announcementKey
  useEffect(() => {
    if (!announcement || paused) return
    const id = window.setTimeout(() => setAnnouncedKey(announcementKey), ANNOUNCEMENT_MS)
    return () => window.clearTimeout(id)
  }, [announcementKey, announcement, paused])
  useEffect(() => {
    if (!roundResult || paused) return
    const duration = roundResult.kind === 'numeric' ? PACING.numericReview : PACING.quizReview
    const id = window.setTimeout(() => {
      if (phase === 'tiebreak-review') dispatch({ type: 'advance-tie' })
      else setReviewedResult(roundResult)
    }, duration)
    return () => window.clearTimeout(id)
  }, [roundResult, paused, phase])
  const timerKey = announcementKey
  const remainingMs = useCountdown(timedPhase, QUIZ_TIME_MS, () => {
    if (phase === 'tiebreak') return dispatch({ type: 'finish-tie' })
    if (phase === 'expansion') {
      timeline.finishInput()
      return
    }
    dispatch({
      type: phase === 'expansion-final'
        ? 'finish-final'
        : phase === 'battle-warmup'
          ? 'finish-warmup'
          : 'finish-number',
    })
  }, timerKey, paused || announcement || Boolean(roundResult))

  useEffect(() => {
    if (!match || paused || announcement || roundResult || (phase === 'expansion' && !timeline.questionAcceptsAnswers)) return
    const timers: number[] = []
    const schedule = (callback: () => void, delay: number) => {
      timers.push(window.setTimeout(callback, delay))
    }
    const scheduleBotAnswer = (
      playerId: PlayerId,
      delay: number,
      value: number,
      send: () => void,
    ) => {
      const player = PLAYER_BY_ID[playerId]
      const fallbackDelay = QUIZ_TIME_MS - BOT_FALLBACK_BUFFER_MS
      const safeDelay = Math.min(delay, fallbackDelay - 100)
      console.info(`[bot] ${player.name} начал думать`)
      schedule(() => {
        console.info(`[bot] ${player.name} отправил ответ ${value}`)
        send()
      }, safeDelay)
      schedule(() => {
        console.info(`[bot] ${player.name} отправил fallback-ответ ${value}`)
        send()
      }, fallbackDelay)
    }
    if (phase === 'tiebreak' && match.tiebreak) {
      const tie = match.tiebreak
      const skill = BOT_SKILL[match.settings.difficulty]
      for (const id of tie.ids) {
        if (id === 'you' || tie.answers[id] !== null) continue
        const value = tie.round === 1 ? botQuizChoice(match.warmupQuestion.correctIndex, skill) : botNumericGuess(match.numericQuestion.answer, skill)
        scheduleBotAnswer(id, botAnswerDelayMs(skill, QUIZ_TIME_MS), value, () => dispatch({ type: 'answer-tie', id, value }))
      }
    }
    if (phase === 'expansion') {
      PLAYERS.filter((player) => match.playerIds.includes(player.id) && player.kind === 'bot' && match.expansionAnswers[player.id] === null)
        .forEach((player) => {
          const value = botQuizChoice(match.expansionQuestion.correctIndex, BOT_SKILL[match.settings.difficulty])
          scheduleBotAnswer(player.id, botAnswerDelayMs(BOT_SKILL[match.settings.difficulty], QUIZ_TIME_MS), value, () => dispatch({ type: 'answer-expansion', id: player.id, pick: value, answeredAt: performance.now() }))
        })
    }
    if (phase === 'expansion-final') {
      PLAYERS.filter((player) => match.playerIds.includes(player.id) && player.kind === 'bot' && match.finalAnswers[player.id] === null)
        .forEach((player) => {
          const value = botNumericGuess(match.finalQuestion.answer, BOT_SKILL[match.settings.difficulty])
          scheduleBotAnswer(player.id, botAnswerDelayMs(BOT_SKILL[match.settings.difficulty], QUIZ_TIME_MS), value, () => dispatch({ type: 'answer-final', id: player.id, value, answeredAt: performance.now() }))
        })
    }
    if (phase === 'battle-select' && PLAYER_BY_ID[match.attacker].kind === 'bot') {
      const target = pickRandom(getAttackTargets(match.arena, match.attacker), 1)[0]
      if (target) schedule(() => dispatch({ type: 'select-attack', row: target.row, col: target.col }), PACING.botAttack)
    }
    if (phase === 'battle-warmup' && match.defender) {
      [match.attacker, match.defender]
        .filter((id) => match.warmupAnswers[id] === null && PLAYER_BY_ID[id].kind === 'bot')
        .forEach((id) => {
          const value = botQuizChoice(match.warmupQuestion.correctIndex, BOT_SKILL[match.settings.difficulty])
          scheduleBotAnswer(id, botAnswerDelayMs(BOT_SKILL[match.settings.difficulty], QUIZ_TIME_MS), value, () => dispatch({ type: 'answer-warmup', id, pick: value }))
        })
    }
    if (phase === 'battle-number' && match.defender) {
      [match.attacker, match.defender]
        .filter((id) => match.numericAnswers[id] === null && PLAYER_BY_ID[id].kind === 'bot')
        .forEach((id) => {
          const value = botNumericGuess(match.numericQuestion.answer, BOT_SKILL[match.settings.difficulty])
          scheduleBotAnswer(id, botAnswerDelayMs(BOT_SKILL[match.settings.difficulty], QUIZ_TIME_MS), value, () => dispatch({ type: 'answer-number', id, value }))
        })
    }
    return () => timers.forEach((id) => window.clearTimeout(id))
  }, [phase, paused, announcement, roundResult, timeline.questionAcceptsAnswers, match?.expansionRound, match?.battleRound, match?.target?.row, match?.target?.col, match?.numericQuestion.id, match?.usedNumericQuestionIds.length])

  useEffect(() => {
    if (paused || roundResult || !['battle-approach', 'battle-result'].includes(phase)) return
    const id = window.setTimeout(() => dispatch({ type: phase === 'battle-approach' ? 'finish-battle-approach' : 'finish-battle-result' }), phase === 'battle-approach' ? PACING.approach : PACING.battleMap)
    return () => window.clearTimeout(id)
  }, [phase, paused, roundResult])

  const togglePause = () => {
    setSettingsOpen(false)
    setPaused((value) => !value)
  }

  const watchingDuel = Boolean(match && match.attacker !== 'you' && match.defender !== 'you')
  const humanQuestion = (question: QuizQuestion, answers: Answers, type: 'expansion' | 'warmup') => (
    <QuestionPanel
      question={question}
      remainingMs={remainingMs}
      watching={type === 'warmup' && watchingDuel}
      locked={answers.you !== null || paused || (type === 'expansion' && timeline.inputExiting)}
      selected={answers.you}
      result={type === 'expansion' && timeline.resultVisible ? answers.you === question.correctIndex : null}
      onChoose={(pick) => {
        const send = () => type === 'expansion'
          ? dispatch({ type: 'answer-expansion', id: 'you', pick, answeredAt: performance.now() })
          : dispatch({ type: 'answer-warmup', id: 'you', pick })
        if (type === 'expansion') timeline.queueAnswer(send)
        else send()
      }}
    />
  )
  const battleTargetKeys = phase === 'battle-select' && match && match.attacker === 'you'
    ? new Set(getAttackTargets(match.arena, match.attacker).map((cell) => cellKey(cell.row, cell.col)))
    : undefined
  const expansionQueuePosition = match?.expansionQueue.indexOf('you') ?? -1
  const activeTurn = match
    ? phase.startsWith('battle')
      ? match.attacker
      : phase === 'expansion-review'
        ? match.expansionQueue[0] ?? null
        : match.pendingCapture ?? null
    : null
  const finalHumanLocked = match?.finalAnswers.you !== null

  useEffect(() => {
    if (phase !== 'results' || !match || recordedMatch.current) return
    const entry = historyEntryFromMatch(match)
    const previous = readPveStats()
    savePveStats({
      games: previous.games + 1,
      wins: previous.wins + (entry.winnerId === 'you' ? 1 : 0),
      mcCorrect: previous.mcCorrect + match.pveStats.mcCorrect,
      mcAnswered: previous.mcAnswered + match.pveStats.mcAnswered,
      numericDeviationTotal: previous.numericDeviationTotal + match.pveStats.numericDeviationTotal,
      numericAnswered: previous.numericAnswered + match.pveStats.numericAnswered,
    })
    savePveHistory([entry, ...readPveHistory()])
    recordedMatch.current = true
  }, [phase, match])

  return <div className={`arena ${phase === 'home' ? '' : `game-shell game-phase-${phase}`}`}>
    {phase !== 'home' ? <header className="topbar">
      <div><p className="kicker">Арена</p><h1>Ближе всех</h1></div>
      {match ? <div className="topbar-tools"><PhaseBadge phase={phase} match={match} /><PlayerDock playerIds={match.playerIds} scores={match.scores} highlight={activeTurn} badges={{ [match.attacker]: phase.startsWith('battle') ? 'атакует' : undefined }} /><div className={`settings-menu${settingsOpen ? ' is-open' : ''}`}><button type="button" className="settings-button" aria-label="Настройки" aria-expanded={settingsOpen} onClick={() => setSettingsOpen((open) => !open)}><span aria-hidden="true">⚙</span></button>{settingsOpen ? <div className="settings-popover"><button type="button" className="pause-button" onClick={togglePause}>{paused ? 'Продолжить' : 'Приостановить игру'}</button><button type="button" className="exit-button" onClick={exitGame}>Выйти из игры</button></div> : null}</div></div> : null}
    </header> : null}
    <main className="stage">
      {phase === 'home' && homeScreen === 'stats' ? <StatsScreen stats={readPveStats()} onBack={() => setHomeScreen('menu')} onHistory={() => setHomeScreen('history')} /> : null}
      {phase === 'home' && homeScreen === 'ranked' ? <RankedScreen onBack={() => setHomeScreen('menu')} /> : null}
      {phase === 'home' && homeScreen === 'friends' ? <FriendsScreen onBack={() => setHomeScreen('menu')} /> : null}
      {phase === 'home' && homeScreen === 'history' ? <HistoryScreen entries={readPveHistory()} onBack={() => setHomeScreen('stats')} /> : null}
      {phase === 'home' && homeScreen === 'bot-settings' ? <BotGameSettings settings={botSettings} topics={BOT_TOPICS.map(name => ({ name, count: [...LOCALIZED_QUIZ_QUESTIONS, ...LOCALIZED_NUMERIC_QUESTIONS].filter(q => (q.category ?? 'Общие знания') === name).length }))} onChange={updateBotSettings} onStart={startMatch} onBack={() => setHomeScreen('menu')} /> : null}
      {phase === 'home' && homeScreen === 'menu' ? <MenuScreen notice={menuNotice} onStart={openBotSettings} onStats={() => setHomeScreen('stats')} onRanked={() => setHomeScreen('ranked')} onFriends={() => setHomeScreen('friends')} /> : null}
      <AnimatePresence mode="wait">
        {match && !roundResult && (timeline.mapVisible || (phase !== 'home' && phase !== 'results' && phase !== 'expansion' && !questionPhase)) ? <motion.div key="map" className={`map-stage ${timeline.mapReturning ? 'is-returning' : ''}`} initial={{ opacity: 0.5, y: 10, filter: 'blur(10px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} exit={{ opacity: 0, y: -10, filter: 'blur(10px)' }} transition={{ duration: Math.max(ANIMATION_TIMINGS.minTransition, timeline.mapReturning ? ANIMATION_TIMINGS.mapReturn : ANIMATION_TIMINGS.minTransition) / 1000 }}><MapActionBanner phase={phase} match={match} />{phase.startsWith('battle-') ? <BotBattleMap match={match} phase={phase} onChoose={(row, col) => dispatch({ type: 'select-attack', row, col })} /> : <ArenaGrid cells={match.arena} activePlayer={phase === 'expansion-capture' && match.pendingCapture === 'you' ? 'you' : null} selectableKeys={battleTargetKeys} lastCapturedKey={match.lastCapturedKey} onCapture={(row, col) => phase === 'battle-select' ? dispatch({ type: 'select-attack', row, col }) : dispatch({ type: 'capture-expansion', row, col })} />}</motion.div> : null}
        {((phase === 'expansion' && timeline.questionVisible) || (questionPhase && phase !== 'expansion' && !announcement && !roundResult)) ? <motion.div key="question" className={`question-stage ${timeline.inputExiting ? 'is-exiting' : ''}`} initial={{ opacity: 0, y: 50 }} animate={{ opacity: timeline.inputExiting ? 0 : 1, y: timeline.inputExiting ? -12 : 0 }} exit={{ opacity: 0, y: -18 }} transition={{ duration: (timeline.inputExiting ? ANIMATION_TIMINGS.inputExit : ANIMATION_TIMINGS.questionEnter) / 1000 }}>
          {phase === 'expansion' && match ? <>{expansionQueuePosition >= 0 ? <p className="queue-status">Ты в очереди захвата: {expansionQueuePosition + 1}-й</p> : null}{humanQuestion(match.expansionQuestion, match.expansionAnswers, 'expansion')}{match.expansionAnswers.you !== null && !expansionAllAnswered ? <p className="timeline-status">Ожидание соперников...</p> : null}</> : null}
          {phase === 'tiebreak' && match?.tiebreak && <Decider
            names={match.tiebreak.ids.map(id => PLAYER_BY_ID[id].name)}
            question={match.tiebreak.round === 1 ? match.warmupQuestion : match.numericQuestion}
            selected={match.tiebreak.answers.you} watching={!match.tiebreak.ids.includes('you')}
            remainingMs={remainingMs} paused={paused} send={value => dispatch({ type: 'answer-tie', id: 'you', value })} />}
          {phase === 'expansion-final' && match ? <NumberPanel lastCell question={match.finalQuestion} remainingMs={remainingMs} disabled={finalHumanLocked || paused} answered={finalHumanLocked} onAnswer={(value) => dispatch({ type: 'answer-final', id: 'you', value, answeredAt: performance.now() })} /> : null}
          {phase === 'battle-warmup' && match && match.defender ? <><DuelLine attacker={match.attacker} defender={match.defender} />{humanQuestion(match.warmupQuestion, match.warmupAnswers, 'warmup')}</> : null}
          {phase === 'battle-number' && match && match.defender ? <><DuelLine attacker={match.attacker} defender={match.defender} />{<NumberPanel key={match.usedNumericQuestionIds.length} question={match.numericQuestion} remainingMs={remainingMs}
            watching={watchingDuel} disabled={paused || match.numericAnswers.you !== null} answered={match.numericAnswers.you !== null} onAnswer={(value) => dispatch({ type: 'answer-number', id: 'you', value })} />}</> : null}
        </motion.div> : null}
      </AnimatePresence>
      {phase === 'expansion' && (timeline.step === 'announcing' || timeline.step === 'pre-timer') ? <TimelineOverlay><RoundAnnouncement phase={phase} match={match} /></TimelineOverlay> : null}
      {announcement ? <RoundAnnouncement phase={phase} match={match} /> : null}
      {paused ? <PauseOverlay onResume={togglePause} /> : null}
      {timeline.resultVisible && completedRoundResult?.kind === 'quiz' ? <RoundResultOverlay result={completedRoundResult} humanCorrect={match?.expansionAnswers.you === completedRoundResult.question.correctIndex} /> : null}
      {roundResult ? <RoundResultOverlay result={roundResult} /> : null}
      {phase === 'expansion-between' ? <section className="panel transition-panel"><p className="kicker">Переход</p><h2>Следующий раунд скоро начнется</h2><PauseProgress progress={timeline.progress} /><div className="transition-dots" aria-hidden="true"><i /><i /><i /></div></section> : null}
      {phase === 'battle-select' && match && match.attacker === 'you' ? <p className="map-instruction">Выбери подсвеченную вражескую соту на карте</p> : null}
      {phase === 'results' && match ? <FinalResultsScreen winnerId={match.winnerId} players={match.playerIds.map((playerId) => ({
        playerId,
        name: PLAYER_BY_ID[playerId].name,
        color: PLAYER_BY_ID[playerId].accent,
        totalScore: match.scores[playerId],
        mcCorrect: match.mcStats[playerId].correct,
        mcTotal: match.mcStats[playerId].total,
        hexCount: match.arena.filter((cell) => cell.owner === playerId).length,
      }))} onMenu={exitGame} /> : null}
    </main>
    <footer className="cartographic-footer" aria-hidden="true"><span>Знания объединяют</span></footer>
  </div>
}

function MapActionBanner({ phase, match }: { phase: Phase; match: Match }) {
  if (phase === 'expansion-capture' && match.pendingCapture) {
    const player = PLAYER_BY_ID[match.pendingCapture]
    const pendingPlayerHasTerritory = match.arena.some((cell) => cell.owner === match.pendingCapture)
    return <div className="map-action-banner" style={{ ['--accent' as string]: player.accent }}>
      <span><Character color={player.accent} /></span>
      <div><strong>{match.pendingCapture === 'you' ? 'Твой захват' : `${player.name} выбирает соту`}</strong><small>{match.pendingCapture === 'you' ? pendingPlayerHasTerritory ? 'Выбери подсвеченную соседнюю территорию' : 'Поставь первую соту в любом месте карты' : pendingPlayerHasTerritory ? 'Граница карты меняется прямо сейчас' : 'Игрок ставит первую соту на пустой карте'}</small></div>
    </div>
  }
  if (phase === 'battle-select') {
    const player = PLAYER_BY_ID[match.attacker]
    return <div className="map-action-banner is-battle" style={{ ['--accent' as string]: player.accent }}>
      <AttackDial players={match.playerIds.map(id => PLAYER_BY_ID[id])} attacker={player.id} />
      <div><strong>{match.attacker === 'you' ? 'Выбери цель атаки' : `${player.name} готовит атаку`}</strong><small>Доступные вражеские соты подсвечены на карте</small></div>
    </div>
  }
  if (phase === 'expansion-final') {
    return <div className="map-action-banner is-final">
      <span>?</span>
      <div><strong>Спор за последние земли</strong><small>Каждая оставшаяся сота решается числовым раундом</small></div>
    </div>
  }
  return null
}

function PhaseBadge({ phase, match }: { phase: Phase; match: Match }) {
  if (match.tiebreak) return <FinalBadge round={match.tiebreak.round} />
  const battle = phase.startsWith('battle') || phase === 'results'
  const maxBattleRounds = maxBattleRoundsFor(match)
  return <div className="phase-badge"><strong>{battle ? 'Битва' : 'Завоевание'}</strong><small>{battle ? `Раунд ${Math.min(match.battleRound + 1, maxBattleRounds)} / ${maxBattleRounds}` : `Раунд ${match.expansionRound}`}</small></div>
}

function RoundAnnouncement({ phase, match }: { phase: Phase; match: Match | null }) {
  if (phase === 'tiebreak' && match?.tiebreak) return <RoundIntro title="Решающий раунд" subtitle={match.tiebreak.round === 1 ? 'Вопрос с вариантами' : 'Кто ближе к ответу?'} />
  const battle = phase.startsWith('battle')
  const numeric = phase === 'expansion-final' || phase === 'battle-number'
  const maxBattleRounds = match ? maxBattleRoundsFor(match) : MAX_BATTLE_ROUNDS
  const title = phase === 'expansion-final' ? 'Последняя сота' : battle ? `Раунд ${Math.min((match?.battleRound ?? 0) + 1, maxBattleRounds)} из ${maxBattleRounds}` : `Раунд ${match?.expansionRound ?? 1}`
  return <RoundIntro title={title} subtitle={numeric ? 'Числовая дуэль' : 'Викторина'} />
}

function RoundIntro({ title, subtitle }: { title: string; subtitle: string }) {
  return <motion.section className="round-announcement" initial={{ opacity: 0, scale: 0.8, y: 18 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96, y: -12 }} transition={{ duration: ANIMATION_TIMINGS.announcementScale / 1000 }}>
    <p className="kicker">Новый раунд</p>
    <h2>{title}</h2>
    <p>{subtitle}</p>
    <span className="announcement-mark">✦</span>
  </motion.section>
}

function TimelineOverlay({ children }: { children: ReactNode }) {
  return <motion.div className="timeline-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: ANIMATION_TIMINGS.minTransition / 1000 }}>
    {children}
  </motion.div>
}

function PauseProgress({ progress }: { progress: number }) {
  return <div className="pause-progress" aria-label={`Пауза ${Math.round(progress * 100)}%`}><span style={{ width: `${Math.round(progress * 100)}%` }} /></div>
}

function PauseOverlay({ onResume }: { onResume: () => void }) {
  return <motion.div className="pause-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}><section className="pause-card"><p className="kicker">Игра приостановлена</p><h2>Пауза</h2><p>Таймер и ответы остановлены.</p><button type="button" className="primary" onClick={onResume}>Продолжить</button></section></motion.div>
}

type RoundPlayer = { id: string; name: string; accent: string; answer: number | null }
type RoundDisplay =
  | { kind: 'quiz'; question: { category?: string; prompt: string; options: string[]; correctIndex: number } }
  | { kind: 'numeric'; lastWinner?: string | null; question: { answer: number } }

function RoundResultOverlay({ result, humanCorrect = null }: { result: RoundResult; humanCorrect?: boolean | null }) {
  const team = (result.participants ?? PLAYER_IDS).map(id => ({ ...PLAYER_BY_ID[id], answer: result.answers[id] }))
  return <RoundReveal result={result} team={team} humanCorrect={humanCorrect} />
}

function RoundReveal({ result, team, humanCorrect }: { result: RoundDisplay; team: RoundPlayer[]; humanCorrect: boolean | null }) {
  if (result.kind === 'quiz') {
    const correctIndex = result.question.correctIndex
    return <motion.div className="round-result-overlay" initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -18 }} transition={{ duration: ANIMATION_TIMINGS.resultReveal / 1000 }}>
      <section className="round-result-card">
        <div className="round-heading">
          <BadgeIcon kind="accuracy" />
          <span>{result.question.category ?? 'Общие знания'}</span>
          {humanCorrect !== null && <strong className={humanCorrect ? 'hit' : 'miss'}>{humanCorrect ? 'Верно!' : 'Неверно'}</strong>}
        </div>
        <h2 className="question-text">{result.question.prompt}</h2>
        <div className="result-options">
          {result.question.options.map((option, index) => {
            const players = team.filter(player => player.answer === index)
            return <motion.div key={index} className={`result-option ${index === correctIndex ? 'is-correct' : ''}`}
              initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
              transition={{ duration: ANIMATION_TIMINGS.minTransition / 1000, delay: index * 0.04 }}>
              <strong>{['А', 'Б', 'В', 'Г'][index]}</strong>
              <span>{option}</span>
              <div className="answer-team">
                {players.map(player => <span key={player.id} role="img" aria-label={player.name}>
                  <Character color={player.accent} />
                </span>)}
              </div>
            </motion.div>
          })}
        </div>
      </section>
    </motion.div>
  }
  const rows = team
    .map(player => {
      const value = player.answer
      const distance = value === null ? null : Math.abs(value - result.question.answer)
      return { ...player, value, distance, exact: value !== null && isExactNumericHit(value, result.question.answer) }
    })
    .sort((a, b) => Number(b.id === result.lastWinner) - Number(a.id === result.lastWinner) || (a.distance ?? Infinity) - (b.distance ?? Infinity))
  const target = result.question.answer
  const spread = Math.max(1, ...rows.map(row => row.distance ?? 0))
  const markers = rows.filter(row => row.value !== null)
  const wonOnTime = result.lastWinner && markers.length > 1 && markers[0].distance === markers[1].distance
  return <motion.div className="round-result-overlay" initial={{ opacity: 0, y: 18 }}
    animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45 }}>
    <section className="round-result-card numeric-review">
      <div className="round-heading"><BadgeIcon kind="accuracy"/>{result.lastWinner === undefined ? 'Числовая дуэль'
        : result.lastWinner === null ? 'Нет ответов · повтор' : `Последняя сота · ${team.find(p => p.id === result.lastWinner)?.name}`}</div>
      <h2>Правильный ответ <b>{target}</b></h2>
      <div className="hit-scale" aria-hidden="true">
        {markers.map((row, i) => row.value !== null && <i key={row.id}
          className={row.exact ? 'bullseye' : ''}
          style={{ left: (50 + 45 * (row.value - target) / spread) + '%',
            top: (50 + (row.exact && markers[1]?.exact !== true ? 0 : (i - (markers.length - 1) / 2) * 21)) + '%',
            backgroundColor: row.accent, animationDelay: (0.32 + i * 0.32) + 's' }} />)}
      </div>
      <div className="numeric-result-cards">
        {rows.map((row, index) => <article key={row.id}
          className={`numeric-result-card ${(result.lastWinner !== undefined ? row.id === result.lastWinner : row.distance !== null && row.distance === rows[0].distance) ? 'is-winner' : ''} ${row.exact ? 'has-exact-bonus' : ''}`}
          style={{ ['--accent' as string]: row.accent, animationDelay: (0.84 + index * 0.32) + 's' }}>
          <Character color={row.accent}/><strong>{row.name}</strong>
          {row.id === result.lastWinner && <em>{wonOnTime ? 'Быстрее · ' : ''}+{CELL_POINTS}</em>}
          <span>{row.value ?? 'нет ответа'}</span>
          {row.exact ? <em>Точно!</em>
            : row.value !== null && <small>Отклонение: {row.value > target ? '+' : ''}{row.value - target}</small>}
        </article>)}
      </div>
    </section>
  </motion.div>
}

function DuelLine({ attacker, defender }: { attacker: PlayerId; defender: PlayerId }) {
  return <DuelPair from={PLAYER_BY_ID[attacker]} to={PLAYER_BY_ID[defender]} />
}

type DuelPlayer = { name: string; accent: string }
function DuelPair({ from, to }: { from: DuelPlayer; to: DuelPlayer }) {
  return <div className="duel-line">
    <Character color={from.accent} />
    <span>{from.name}</span>
    <svg viewBox="0 0 32 24" width="32" height="24" role="img" aria-label="атакует">
      <path d="M2 8h15V3l13 9-13 9v-5H2z" fill="#fff6c1" stroke="#923817" strokeWidth="2" strokeLinejoin="round" />
    </svg>
    <span>{to.name}</span>
    <Character color={to.accent} />
  </div>
}

function FinalBadge({ round }: { round: number }) {
  return <div className="phase-badge"><strong>Финал</strong><small>Раунд {round}</small></div>
}

function Decider({ names, question, selected, watching, remainingMs, paused, send }: {
  names: string[]
  question: { prompt: string; category?: string; options?: string[] }
  selected: number | null
  watching: boolean
  remainingMs: number
  paused?: boolean
  send: (value: number) => void
}) {
  const locked = Boolean(paused || selected !== null || remainingMs <= 0)
  return <>
    <div className="decider-names">За победу · {names.join(' · ')}</div>
    {question.options?.length
      ? <QuestionPanel question={{ ...question, options: question.options }} remainingMs={remainingMs}
          locked={locked} selected={selected} watching={watching} result={null} onChoose={send}
          hint={locked ? undefined : 'Если только ты ответишь верно, ты победишь. При ничьей — числовой вопрос.'} />
      : <NumberPanel question={{ ...question, category: 'Решающий раунд' }} remainingMs={remainingMs}
          disabled={locked} answered={selected !== null} watching={watching} onAnswer={send} />}
  </>
}

const spectatorHint = 'Ты наблюдаешь за дуэлью.'

function QuestionPanel({ question, remainingMs, locked, selected, result, onChoose, hint, watching = false }: {
  question: Pick<QuizQuestion, 'category' | 'prompt'> & { options: string[] }
  remainingMs: number
  locked: boolean
  selected: number | null
  result: boolean | null
  onChoose: (pick: number) => void
  hint?: string
  watching?: boolean
}) {
  return <section className="panel question-card">
    <p className="kicker">{watching ? 'Дуэль' : 'Общий вопрос'} · {question.category ?? 'Общие знания'}</p>
    <h2 className="question-text">{question.prompt}</h2>
    <TimerRing remainingMs={remainingMs} totalMs={QUIZ_TIME_MS} />
    <div className="options">
      {question.options.map((option, index) => {
        const label = <><span className="opt-key">{['А', 'Б', 'В', 'Г'][index]}</span>{option}</>
        if (watching) return <div key={index} className="option spectator-option">{label}</div>
        return <motion.button key={index} type="button" className={`option ${selected === index ? 'is-selected' : ''}`}
          style={{ ['--answer-color' as string]: PLAYER_BY_ID.you.accent }} disabled={locked}
          whileTap={{ scale: 0.95 }} transition={{ duration: ANIMATION_TIMINGS.answerPress / 1000 }}
          onClick={() => onChoose(index)}>{label}</motion.button>
      })}
    </div>
    {result !== null && <p className={`answer-verdict ${result ? 'is-correct' : 'is-wrong'}`}>{result ? 'Правильно!' : 'Неправильно'}</p>}
    <p className="hint">{watching ? spectatorHint : hint ?? (locked ? 'Ответ принят. Ждём остальных игроков.' : `На ответ есть ${Math.round(QUIZ_TIME_MS / 1000)} секунд.`)}</p>
  </section>
}

function NumberPanel({ question, remainingMs, disabled, answered, onAnswer, watching, lastCell }: {
  question: Pick<NumericQuestion, 'category' | 'prompt'>; remainingMs: number; disabled: boolean
  answered: boolean; onAnswer: (value: number) => void; watching?: boolean; lastCell?: boolean
}) {
  const [value, setValue] = useState('')
  return <section className="panel question-card">
    <p className="kicker">{lastCell ? 'Последняя сота' : question.category === 'Числовая дуэль' ? question.category : `Числовая дуэль · ${question.category ?? 'Общие знания'}`}</p>
    <h2 className="question-text">{question.prompt}</h2>
    <TimerRing remainingMs={remainingMs} totalMs={QUIZ_TIME_MS} />
    {!watching && <form className="guess-form" onSubmit={event => {
      event.preventDefault()
      const parsed = Number(value.replace(',', '.'))
      if (!disabled && remainingMs > 0 && value.trim() && Number.isFinite(parsed)) onAnswer(parsed)
    }}>
      <input value={value} onChange={event => setValue(event.target.value)} disabled={disabled} inputMode="decimal" placeholder="Твоё число" aria-label="Числовой ответ" />
      <button type="submit" disabled={disabled || !value.trim() || remainingMs <= 0}>{answered ? 'Принято' : 'Ответить'}</button>
    </form>}
    <p className="hint">{watching ? spectatorHint : lastCell ? 'Соту получает ближайший ответ. При равной точности побеждает тот, кто ответил раньше.' : 'Побеждает ближайший ответ. Скорость не учитывается.'}</p>
  </section>
}

type FinalResultPlayer = {
  playerId: string
  name: string
  color: string
  totalScore: number
  mcCorrect: number
  mcTotal: number
  hexCount: number
}

function mcAccuracy(player: Pick<FinalResultPlayer, 'mcCorrect' | 'mcTotal'>): number | null {
  return player.mcTotal === 0 ? null : Math.round((player.mcCorrect / player.mcTotal) * 100)
}

function AnimatedNumber({ value }: { value: number }) {
  const [display, setDisplay] = useState(0)
  useEffect(() => {
    const startedAt = performance.now()
    let frame = 0
    const tick = () => {
      const progress = Math.min(1, (performance.now() - startedAt) / 800)
      setDisplay(Math.round(value * progress))
      if (progress < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [value])
  return <>{display}</>
}

function FinalResultsScreen({ players, onMenu, winnerId }: { players: FinalResultPlayer[]; onMenu: () => void; winnerId?: string }) {
  const ordered = [...players].sort((a, b) => compareFinish(a.playerId, b.playerId, a.totalScore, b.totalScore, winnerId))
  const decided = ordered.length > 1 && ordered[0].totalScore === ordered[1].totalScore
  return <motion.section className="final-results-screen records-results" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
    <h2 className="finish-title">Результаты матча</h2>
    {ordered[0] ? <div className="match-winner"><Character color={ordered[0].color}/><div><span className="records-eyebrow"><BadgeIcon kind="wins"/> Победитель</span><h3>{ordered[0].name}</h3></div><div className="winner-total"><AnimatedNumber value={ordered[0].totalScore} /><small>очков</small></div></div> : null}
    <div className="standings"><div className="standings-labels"><span>Место / игрок</span><span>Очки</span><span>Точность</span><span>Территории</span></div>
      {ordered.map((player, index) => <div className={`standing-row ${index === 0 ? 'is-first' : ''}`} key={player.playerId}>
        <div className="standing-player"><span className="standing-rank">{index > 1 && player.totalScore === ordered[index-1].totalScore ? 2 : index + 1}</span><Character color={player.color}/><div><strong>{player.name}</strong>{index === 0 && decided && <small>Победа в решающем раунде</small>}</div></div>
        <div><b>{player.totalScore}</b><small className="mobile-metric">Очки</small></div><div><b>{mcAccuracy(player) === null ? '—' : `${mcAccuracy(player)}%`}</b><small>{player.mcCorrect} из {player.mcTotal} верно</small></div><div><b>{player.hexCount}</b><small className="mobile-metric">Территории</small></div>
      </div>)}
    </div><p className="records-note">{decided ? 'При равных очках победитель определился в финале.' : 'Победил игрок с наибольшим количеством очков.'}</p>
    <button type="button" className="wood-plaque plaque-red final-menu-button" onClick={onMenu}>В главное меню</button>
  </motion.section>
}

function StatsScreen({ stats, onBack, onHistory }: { stats: PveStats; onBack: () => void; onHistory: () => void }) {
  const accuracy = stats.mcAnswered ? Math.round(stats.mcCorrect / stats.mcAnswered * 100) : null
  const winRate = stats.games ? Math.round(stats.wins / stats.games * 100) : null
  const metrics = [
    { icon: 'games', label: 'Матчи', value: stats.games },
    { icon: 'wins', label: 'Победы', value: stats.wins },
    { icon: 'rate', label: 'Доля побед', value: winRate === null ? '—' : `${winRate}%` },
    { icon: 'accuracy', label: 'Точность', value: accuracy === null ? '—' : `${accuracy}%` },
  ] as const
  return <section className="stats-screen records-screen">
    <GameHeading title="Моя статистика" onBack={onBack} />
    <div className="record-metrics">
      {metrics.map(({ icon, label, value }) => <div key={icon}>
        <BadgeIcon kind={icon}/><span>{label}</span><strong>{value}</strong>
      </div>)}
    </div>
    <div className="record-panels">
      <section className="record-panel">
        <h3>Вопросы с вариантами</h3>
        <div className="accuracy-meter" role="img" aria-label={accuracy === null ? 'Пока нет ответов' : `Точность ${accuracy}%`}><i style={{ width: `${accuracy ?? 0}%` }} /></div>
        <StatsColumn rows={[[ 'Правильных', String(stats.mcCorrect)], ['Всего ответов', String(stats.mcAnswered)]]} />
      </section>
      <section className="record-panel">
        <h3>Числовые дуэли</h3>
        <StatsColumn rows={[[ 'Всего ответов', String(stats.numericAnswered)], ['Среднее отклонение', stats.numericAnswered ? (stats.numericDeviationTotal / stats.numericAnswered).toFixed(1) : '—']]} />
        <p className="records-note">Средняя разница с верным числом по модулю. Единицы измерения в вопросах могут отличаться.</p>
      </section>
    </div>
    <button className="record-history-link" type="button" onClick={onHistory}>
      <span><strong>История игр</strong><small>Счёт и соперники по матчам</small></span><span aria-hidden="true">→</span>
    </button>
    <p className="records-note">{!stats.games ? 'Заверши первую игру с ботами, чтобы увидеть результаты.' : 'Учтены только игры с ботами на этом устройстве.'}</p>
  </section>
}

function PartyFaces({ count = 3 }: { count?: number }) {
  return <div className="party-faces" aria-hidden="true">
    {PLAYERS.slice(0, count).map(player => <Character key={player.id} color={player.accent} />)}
  </div>
}

function RankedScreen({ onBack }: { onBack: () => void }) {
  const [notice, setNotice] = useState('')
  return <section className="party-screen league">
    <GameHeading title="Рейтинговая игра" onBack={onBack} />
    <div className="party-content">
      <div className="league-fox" aria-hidden="true" />
      {([['Игра втроём', 3], ['Дуэль', 2]] as const).map(([label, count]) =>
        <button key={label} type="button" className="league-mode" onClick={() => setNotice(`Режим «${label}» пока недоступен.`)}>
          <PartyFaces count={count} />
          <span>{label}<small>{count === 3 ? 'Каждый за себя' : 'Один на один'}</small></span>
          <b>Скоро</b>
        </button>
      )}
      <p className="party-notice" role="status">{notice}</p>
    </div>
  </section>
}

function BotBattleMap({ match, phase, onChoose }: { match: Match; phase: Phase; onChoose: (row: number, col: number) => void }) {
  const captured = match.target && match.arena.find(cell => cell.row === match.target!.row && cell.col === match.target!.col)?.owner === match.attacker
  return <>
    <OnlineArenaGrid capturedKey={(phase === 'battle-result' && captured) || (phase === 'battle-select' && match.battleRound === 0) ? match.lastCapturedKey : null} viewerPlayerId="you" onChoose={onChoose} state={{
      phase: phase === 'battle-approach' ? 'battle-approach' : phase === 'battle-result' ? 'battle-result' : 'battle-select',
      battleRound: match.battleRound,
      arena: match.arena.map(cell => ({ row: cell.row, col: cell.col, ownerId: cell.owner })),
      players: match.playerIds.map(id => ({ id, name: PLAYER_BY_ID[id].name, color: PLAYER_BY_ID[id].accent, telegramId: null, status: 'connected', socketId: null, joinedAt: 0, disconnectedAt: null })),
      availableHexes: phase === 'battle-select' ? getAttackTargets(match.arena, match.attacker).map(cell => cellKey(cell.row, cell.col)) : [],
      activePlayerId: match.attacker,
      selectedAttack: match.target ? { row: match.target.row, col: match.target.col, ownerId: match.defender } : null,
      roundResult: phase === 'battle-result' ? { correctPlayerIds: [], exactBonusPlayerIds: [], battleWinnerId: captured ? match.attacker : match.defender ?? undefined } : null,
    }} />
    {phase === 'battle-result' ? <p className="map-instruction">{captured ? `${PLAYER_BY_ID[match.attacker].name} захватывает соту!` : 'Атака отбита — территория остаётся защитнику'}</p> : null}
  </>
}

const teamPalette = new Map(['#b55239', '#6f8d32', '#58758f'].map((color, i) => [color, PLAYERS[i].accent]))

function FriendsScreen({ onBack }: { onBack: () => void }) {
  const [roomCode, setRoomCode] = useState(() => getInviteRoomCode())
  const [room, setState] = useState<MultiplayerGameState | null>(null)
  // Keep the server's team identifiers stable for existing rooms and substitute bots.
  const state = room && { ...room, players: room.players.map(player => ({
    ...player, color: teamPalette.get(player.color) ?? player.color,
  })) }
  const [viewerPlayerId, setViewerPlayerId] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [socket, setSocket] = useState<MultiplayerSocket | null>(null)
  const currentRoomCode = state?.roomCode ?? null
  const isHost = Boolean(state && viewerPlayerId && state.hostPlayerId === viewerPlayerId)
  const humanPlayers = state?.players.filter((player) => !player.botReplacementFor) ?? []
  const canStart = Boolean(isHost && state?.status === 'waiting' && humanPlayers.length >= 2)
  const categoryOptions = BOT_TOPICS
  useTelegramControls(onBack, currentRoomCode)

  useEffect(() => {
    if (!currentRoomCode) return
    const socket = connectMultiplayerSocket(currentRoomCode, setState, setNotice, setViewerPlayerId)
    socket.on('connect_error', (error) => setNotice(`Ошибка подключения: ${error.message}`))
    socket.on('error_message', setNotice)
    setSocket(socket)
    return () => {
      socket.disconnect()
      setSocket(null)
    }
  }, [currentRoomCode])

  const createRoom = async () => {
    try {
      const response = await createMultiplayerRoom()
      setState(response.state)
      setViewerPlayerId(response.playerId)
      setRoomCode(response.roomCode)
      setNotice('')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Не удалось создать комнату')
    }
  }

  const joinRoom = async () => {
    try {
      const response = await joinMultiplayerRoom(roomCode)
      setState(response.state)
      setViewerPlayerId(response.playerId)
      setNotice('')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Не удалось войти в комнату')
    }
  }

  const updateSettings = (settings: MultiplayerRoomSettings) => {
    if (!socket || !state || !isHost) return
    socket.emit('room_settings_updated', { roomId: state.roomId, settings }, (response) => {
      setNotice(response.ok ? '' : response.error)
    })
  }

  const patchSettings = (patch: Partial<MultiplayerRoomSettings>) => {
    if (!state) return
    updateSettings({ ...state.settings, ...patch })
  }

  const toggleCategory = (category: string) => {
    if (!state) return
    const selected = new Set(state.settings.categories)
    if (selected.has(category)) selected.delete(category)
    else selected.add(category)
    patchSettings({ categories: [...selected] })
  }

  const startGame = () => {
    if (!socket || !state) return
    socket.emit('game_started', { roomId: state.roomId }, (response) => {
      setNotice(response.ok ? 'Матч запущен' : response.error)
    })
  }

  if (state && (state.status === 'playing' || state.status === 'finished')) {
    return <OnlineGameView state={state} socket={socket} viewerPlayerId={viewerPlayerId} onBack={onBack} />
  }

  return <section className="party-screen">
    <GameHeading title={state ? 'Лобби' : 'С друзьями'} onBack={onBack} />
    {!state ? <div className="party-content">
      <div className="party-card create-card">
        <PartyFaces />
        <h3>Своя игра</h3>
        <p>Выбери карту и темы, затем пригласи друзей.</p>
        <button type="button" className="primary" onClick={createRoom}>Создать комнату</button>
      </div>
      <form className="party-card join-card" onSubmit={event => {
        event.preventDefault()
        if (roomCode.length === 6) void joinRoom()
      }}>
        <label htmlFor="party-code">Код комнаты</label>
        <input id="party-code" value={roomCode} onChange={event => setRoomCode(event.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" placeholder="000000" />
        <button className="party-blue" type="submit" disabled={roomCode.length !== 6}>Войти по коду</button>
      </form>
    </div> : <div className="party-content lobby">
      <div className="party-card">
        <div className="invite-row">
          <div><small>Код комнаты</small><strong>{state.roomCode}</strong></div>
          <button type="button" className="party-blue" onClick={() => shareTelegramInvite(state.roomCode)}>Пригласить друга ↗</button>
        </div>
        <div className="party-seats">
          {humanPlayers.map(player => <div key={player.id} className="party-seat" style={{ ['--seat' as string]: player.color }}>
            <Character color={player.color} />
            <strong>{player.name}</strong>
            <small>{player.status !== 'connected' ? 'Нет связи' : player.id === state.hostPlayerId ? 'Ведущий' : 'В комнате'}</small>
          </div>)}
          {Array.from({ length: Math.max(0, state.settings.maxPlayers - humanPlayers.length) }, (_, index) =>
            <div className="party-seat vacant" key={index}><b aria-hidden="true">?</b><small>Ждём игрока</small></div>)}
        </div>
      </div>
      <div className="party-card lobby-options">
        <h3>Настройки матча</h3>
        {!isHost && <div className="guest-settings">
          <span>{state.settings.maxPlayers === 2 ? 'Дуэль' : 'Трое игроков'}</span>
          <span>{[0, 7, 19, 37][state.settings.arenaRadius]} сот</span>
          <span>{state.settings.categories.length ? state.settings.categories.join(', ') : 'Все темы'}</span>
        </div>}
        {isHost ? <>
          <div className="friends-setting-row">
            <p>Формат</p>
            <button type="button" aria-pressed={state.settings.maxPlayers === 2} className={state.settings.maxPlayers === 2 ? 'is-selected' : ''} onClick={() => patchSettings({ maxPlayers: 2 })}>1 на 1</button>
            <button type="button" aria-pressed={state.settings.maxPlayers === 3} className={state.settings.maxPlayers === 3 ? 'is-selected' : ''} onClick={() => patchSettings({ maxPlayers: 3 })}>Трое</button>
          </div>
          <div className="friends-setting-row">
            <p>Карта</p>
            <button type="button" aria-pressed={state.settings.arenaRadius === 1} className={state.settings.arenaRadius === 1 ? 'is-selected' : ''} onClick={() => patchSettings({ arenaRadius: 1 })}>7 сот</button>
            <button type="button" aria-pressed={state.settings.arenaRadius === 2} className={state.settings.arenaRadius === 2 ? 'is-selected' : ''} onClick={() => patchSettings({ arenaRadius: 2 })}>19 сот</button>
            <button type="button" aria-pressed={state.settings.arenaRadius === 3} className={state.settings.arenaRadius === 3 ? 'is-selected' : ''} onClick={() => patchSettings({ arenaRadius: 3 })}>37 сот</button>
          </div>
          <details className="friends-topics"><summary>Темы вопросов · {state.settings.categories.length || 'все'}</summary><div className="friends-category-grid" aria-label="Темы комнаты">
            {categoryOptions.map((category) => <button key={category} type="button" aria-pressed={state.settings.categories.includes(category)} className={state.settings.categories.includes(category) ? 'is-selected' : ''} onClick={() => toggleCategory(category)}>{category}</button>)}
          </div></details>
          <button type="button" className="primary" disabled={!canStart} onClick={startGame}>Начать игру</button>
          {!canStart && <p>Для старта нужен ещё один игрок.</p>}
        </> : <p>Ведущий выбирает настройки и запускает матч.</p>}
      </div>
    </div>}
    {notice && <p className="party-notice" role="status">{notice}</p>}
  </section>
}

function useServerRemainingMs(timerEndsAt: number | null): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!timerEndsAt) return
    setNow(Date.now())
    const id = window.setInterval(() => setNow(Date.now()), 100)
    return () => window.clearInterval(id)
  }, [timerEndsAt])
  return timerEndsAt ? Math.max(0, timerEndsAt - now) : 0
}

function OnlineGameView({ state, socket, viewerPlayerId, onBack }: { onBack: () => void; state: MultiplayerGameState; socket: MultiplayerSocket | null; viewerPlayerId: string | null }) {
  const remainingMs = useServerRemainingMs(state.timerEndsAt)
  const active = state.players.find((player) => player.id === state.activePlayerId)
  const [notice, setNotice] = useState('')
  const questionKey = `${state.round}:${state.battleRound}:${state.usedQuestionIds.length}:${state.currentQuestion?.id}`
  const pending = useRef<string | null>(null)
  const [submitted, setSubmitted] = useState<{ key: string; value: number } | null>(null)
  const isParticipant = Boolean(viewerPlayerId && (state.tiebreak?.ids.includes(viewerPlayerId) || state.phase === 'expansion' || (['battle-number', 'battle-warmup'].includes(state.phase) && [state.activePlayerId, state.selectedAttack?.ownerId].includes(viewerPlayerId))))
  const answered = submitted?.key === questionKey || Boolean(viewerPlayerId && state.answerTimes[viewerPlayerId] !== undefined)
  const canAnswer = isParticipant && !answered && remainingMs > 0
  const sendAnswer = (answer: number) => {
    if (!socket?.connected || !canAnswer || pending.current === questionKey) return
    pending.current = questionKey
    setSubmitted({ key: questionKey, value: answer })
    socket.emit('answer_submitted', { roomId: state.roomId, answer }, (response) => {
      if (!response.ok) { pending.current = null; setSubmitted(null) }
      setNotice(response.ok ? '' : response.error)
    })
  }
  const chooseHex = (row: number, col: number) => {
    const event = state.phase === 'battle-select' ? 'attack_chosen' : 'hex_selected'
    socket?.emit(event, { roomId: state.roomId, row, col }, (response) => {
      setNotice(response.ok ? '' : response.error)
    })
  }

  if (state.phase === 'results') return <OnlineFinalResults state={state} viewerPlayerId={viewerPlayerId} onMenu={onBack} />

  const { phase, currentQuestion: question, roundResult: result } = state
  const battle = phase.startsWith('battle-')
  const players = state.players.filter(p => !p.botReplacementFor).map(p => ({
    id: p.id, name: p.id === viewerPlayerId ? 'Ты' : p.name, accent: p.color,
  }))
  const attacker = players.find(p => p.id === state.activePlayerId)
  const defender = players.find(p => p.id === state.selectedAttack?.ownerId)
  const asking = phase === 'tiebreak' || phase === 'expansion' || phase === 'battle-warmup' || phase === 'battle-number'
  const review = phase === 'tiebreak-review' || phase === 'expansion-review' || phase === 'battle-review'
  // Leave the end of the server's result window for the capture animation.
  const numericReview = result?.correctNumber !== undefined && (review || (phase === 'battle-result' && remainingMs > PACING.battleMap))
  const team = players.filter(p => state.tiebreak ? state.tiebreak.ids.includes(p.id) : !battle || p === attacker || p === defender).map(p => {
    const answer = state.answers[p.id]
    return { ...p, answer: typeof answer === 'number' ? answer : null }
  })
  const maxBattles = players.length === 2 ? DUEL_BATTLE_ROUNDS : MAX_BATTLE_ROUNDS
  const boardFull = state.arena.every(cell => cell.ownerId !== null)
  const myTurn = active && active.id === viewerPlayerId
  const message = phase === 'battle-select' ? (myTurn ? 'Выбери цель атаки' : `${active?.name} выбирает цель`)
    : phase === 'battle-approach' ? `${active?.name} атакует`
    : phase === 'battle-result' ? (result?.battleWinnerId === active?.id ? `${active?.name} захватывает соту!` : 'Атака отбита!')
    : phase === 'expansion-capture' ? (myTurn ? 'Твой захват' : `${active?.name} выбирает соту`)
    : phase === 'expansion-between' ? 'Захват завершён' : 'Итоги вопроса'

  return <section className="friend-match game-shell">
    <header className="topbar">
      <div className="topbar-tools">
        {state.tiebreak ? <FinalBadge round={state.tiebreak.round} /> : <div className="phase-badge"><strong>{battle ? 'Битва' : 'Завоевание'}</strong>
          <small>Раунд {battle ? `${state.battleRound + 1} / ${maxBattles}` : state.round}</small>
        </div>}
        <PlayerDock players={players} scores={state.scores} highlight={state.activePlayerId}
          badges={battle && active ? { [active.id]: 'атакует' } : undefined} />
        <button type="button" className="settings-button" aria-label="Главное меню" title="Главное меню" onClick={onBack}>←</button>
      </div>
    </header>
    {asking && question ? <motion.div key={questionKey} className="question-stage"
      initial={{ opacity: 0, y: 50 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: ANIMATION_TIMINGS.questionEnter / 1000 }}>
      {battle && attacker && defender && <DuelPair from={attacker} to={defender} />}
      {state.tiebreak ? <Decider names={team.map(p => p.name)} question={question}
        selected={submitted?.key === questionKey ? submitted.value : null} watching={!isParticipant}
        remainingMs={remainingMs} paused={!canAnswer} send={sendAnswer} /> : question.type === 'numeric'
        ? <NumberPanel lastCell={!battle} question={question} disabled={!canAnswer} answered={answered} watching={!isParticipant} remainingMs={remainingMs} onAnswer={sendAnswer} />
        : <QuestionPanel question={question} remainingMs={remainingMs} locked={!canAnswer} result={null}
            selected={submitted?.key === questionKey ? submitted.value : null} onChoose={sendAnswer}
            watching={!isParticipant} hint={!answered && !remainingMs ? 'Время вышло' : undefined} />}
    </motion.div> : <motion.div className="map-stage" key="map"
      initial={{ opacity: 0.5, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: ANIMATION_TIMINGS.minTransition / 1000 }}>
      <div className="map-action-banner" style={{ ['--accent' as string]: active?.color }}>
        {active && (phase === 'battle-select'
          ? <AttackDial players={players} attacker={active.id} />
          : <span><Character color={active.color} /></span>)}
        <div><strong>{message}</strong>
          {phase === 'expansion-capture' && myTurn && <small>Выбери соту с флажком</small>}
          {phase === 'battle-select' && myTurn && <small>Доступные цели выделены золотом</small>}
          {phase === 'battle-result' && question?.type === 'numeric' && <small>Верный ответ: {result?.correctNumber}</small>}
        </div>
      </div>
      <OnlineArenaGrid key={numericReview ? 'review' : 'board'} state={state} viewerPlayerId={viewerPlayerId} onChoose={chooseHex}
        capturedKey={phase === 'battle-result' && result?.battleWinnerId === active?.id && state.selectedAttack
          ? cellKey(state.selectedAttack.row,state.selectedAttack.col) : null} />
    </motion.div>}
    {phase === 'expansion-between' && remainingMs > 0 && remainingMs <= 1100 && <TimelineOverlay>
      <RoundIntro title={boardFull ? 'Битва' : `Раунд ${state.round + 1}`} subtitle={boardFull ? 'Атака территорий' : 'Викторина'} />
    </TimelineOverlay>}
    {review && question && result?.correctOption !== undefined && <RoundReveal team={team}
      humanCorrect={viewerPlayerId && team.some(p => p.id === viewerPlayerId) ? result.correctPlayerIds.includes(viewerPlayerId) : null}
      result={{ kind: 'quiz', question: { ...question, correctIndex: result.correctOption } }} />}
    {numericReview && <RoundReveal team={team} humanCorrect={null} result={{ kind: 'numeric', question: { answer: result.correctNumber! }, lastWinner: battle || state.tiebreak ? undefined : result.numericWinnerId ?? null }} />}
    {notice && <p className="party-notice" role="status">{notice}</p>}
  </section>
}

function OnlineFinalResults({ state, viewerPlayerId, onMenu }: { onMenu: () => void; state: MultiplayerGameState; viewerPlayerId: string | null }) {
  return <FinalResultsScreen winnerId={state.winnerId} players={state.players.filter((player) => !player.botReplacementFor).map((player) => ({
    playerId: player.id,
    name: player.id === viewerPlayerId ? 'Ты' : player.name,
    color: player.color,
    totalScore: state.scores[player.id] ?? 0,
    mcCorrect: state.mcStats[player.id]?.correct ?? 0,
    mcTotal: state.mcStats[player.id]?.total ?? 0,
    hexCount: state.arena.filter((cell) => cell.ownerId === player.id).length,
  }))} onMenu={onMenu} />
}

function HistoryScreen({ entries, onBack }: { entries: PveHistoryEntry[]; onBack: () => void }) {
  const [filter, setFilter] = useState<'all' | 'duel' | 'trio'>('all')
  const visible = entries.filter(entry => filter === 'all' || entry.mode === filter)
  return <section className="history-screen records-screen">
    <GameHeading title="История игр" backLabel="Моя статистика" onBack={onBack} />
    <p className="history-caption">Последние {HISTORY_LIMIT} матчей с ботами на этом устройстве</p>
    <div className="history-toolbar"><div className="record-filters" aria-label="Режим игры">{([['all', 'Все игры'], ['duel', 'Дуэль'], ['trio', 'Троица']] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}</div><span>{visible.length} {visible.length % 10 === 1 && visible.length % 100 !== 11 ? 'матч' : visible.length % 10 >= 2 && visible.length % 10 <= 4 && (visible.length % 100 < 12 || visible.length % 100 > 14) ? 'матча' : 'матчей'}</span></div>
    <div className="record-history-list">{visible.length ? visible.map(entry => <HistoryEntryCard key={entry.id} entry={entry} />) : <div className="record-empty"><h3>{entries.length ? 'Пока нет игр в этом режиме' : 'Пока нет матчей'}</h3><p>Заверши игру с ботами, чтобы увидеть счёт и результаты соперников.</p></div>}</div>
  </section>
}

function HistoryEntryCard({ entry }: { entry: PveHistoryEntry }) {
  const date = new Date(entry.finishedAt)
  const dateLabel = Number.isNaN(date.getTime()) ? 'Дата неизвестна' : new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date)
  return <article className={`record-match ${entry.winnerId === 'you' ? 'is-win' : ''}`}>
    <header><div className="match-team">{entry.players.map(p => <Character key={p.id} color={PLAYER_BY_ID[p.id].accent}/>)}</div><div><span className="match-outcome">{entry.winnerId === 'you' ? 'Победа' : `${entry.playerPlace}-е место`}</span><h3>{entry.mode === 'trio' ? 'Троица' : 'Дуэль'} <span>· {difficultyLabel(entry.difficulty)}</span></h3></div><time dateTime={entry.finishedAt}>{dateLabel}</time></header>
    <div className="record-match-metrics"><div><b>{entry.player.score}</b><span>Очки</span></div><div><b>{playerAccuracyLabel(entry.player.mcCorrect, entry.player.mcTotal)}</b><span>Точность</span></div><div><b>{entry.player.territories}</b><span>Территории</span></div><div><b>{entry.playerPlace}<small> / {entry.players.length}</small></b><span>Место</span></div></div>
    <details><summary>Подробности матча</summary><div className="match-details">{entry.players.map(player => <div key={player.id}><Character color={PLAYER_BY_ID[player.id].accent}/><strong>{player.name}</strong><span>{player.score} очк. · {player.territories} террит.</span></div>)}<p>{arenaSizeLabel(entry.arenaSize)} · Раундов: {entry.rounds.expansion + entry.rounds.battle}</p><p>Темы: {entry.categories.length ? entry.categories.join(', ') : 'Все темы'}</p><p>Верных ответов: {entry.player.mcCorrect} из {entry.player.mcTotal}. Средняя ошибка в числовых ответах: {entry.player.averageNumericError === null ? '—' : `${entry.player.averageNumericError}`}.</p></div></details>
  </article>
}

function StatsColumn({ rows }: { rows: string[][] }) {
  return <div className="stats-column">{rows.map(([label, value]) => <div className="stats-row" key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
}

function MenuScreen({
  notice,
  onStart,
  onStats,
  onRanked,
  onFriends,
}: {
  notice: string
  onStart: () => void
  onStats: () => void
  onRanked: () => void
  onFriends: () => void
}) {
  const [settingsOpen, setSettingsOpen] = useState(false)

  return <section className="menu-map-screen">
    <div className="map-ornament map-ornament-top" aria-hidden="true" />
    <div className="menu-settings-wrap">
      <button type="button" className="menu-settings" aria-label="Настройки" title="Настройки" aria-expanded={settingsOpen} onClick={() => setSettingsOpen((open) => !open)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8.4a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2Zm8.2 3.6c0-.5-.1-1-.2-1.5l2-1.5-2-3.4-2.4 1a9 9 0 0 0-2.6-1.5L14.7 2H9.3L9 5.1a9 9 0 0 0-2.6 1.5L4 5.6 2 9l2 1.5a8 8 0 0 0 0 3L2 15l2 3.4 2.4-1A9 9 0 0 0 9 18.9l.3 3.1h5.4l.3-3.1a9 9 0 0 0 2.6-1.5l2.4 1 2-3.4-2-1.5c.1-.5.2-1 .2-1.5Z" /></svg>
      </button>
      {settingsOpen ? <div className="menu-settings-popover">
        <p className="menu-settings-empty">Настройки матча открываются перед игрой с ботами.</p>
      </div> : null}
    </div>
    <header className="brand">
      <h2>Ближе <span>всех</span></h2>
      <p>Твой ум. Твоя стратегия. Твоя победа.</p>
    </header>
    <div className="quiz-art" aria-hidden="true" />
    <div className="modes" aria-label="Режимы игры">
      <button type="button" className="mode ranked" onClick={onRanked}><i className="mode-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 3h12v5a6 6 0 0 1-12 0ZM6 5H2q0 7 6 7m10-7h4q0 7-6 7m-4 2v6m-5 1h10"/></svg></i><span>Рейтинговая игра<small>Брось вызов лучшим</small></span><b aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></b></button>
      <button type="button" className="mode" onClick={onStart}><i className="mode-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 10a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3ZM12 7V3m-2 0h4m-6 9v3m8-3v3"/></svg></i><span>Битва умов<small>Захватывай территорию с ботами</small></span><b aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></b></button>
      <button type="button" className="mode" onClick={onFriends}><i className="mode-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M15 21v-2a6 5 0 0 0-13 0v2M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Zm4-3a3.5 3.5 0 0 1 0 7m1 3q5 1 5 6"/></svg></i><span>С друзьями<small>Собери свою компанию</small></span><b aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></b></button>
      <button type="button" className="mode" onClick={onStats}><i className="mode-icon" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M4 20V12h4v8m2 0V4h4v16m2 0V8h4v12M2 20h20" /></svg></i><span>Моя статистика<small>Прогресс и история матчей</small></span><b aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></b></button>
    </div>

    {notice ? <p className="menu-notice">{notice}</p> : null}
    <p className="menu-version">v1.0</p>
  </section>
}
