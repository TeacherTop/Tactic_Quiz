vi.mock('@twa-dev/sdk', () => ({default:{}}))
import {expect,it,vi} from 'vitest'
import {reducer} from '../App'
import {defaultBotSettings} from './botSettings'
it.each([[42, 42], [41, 43]])('replays a tied numeric duel (%i, %i) in bot mode', (attackerAnswer, defenderAnswer) => {
 let state = reducer({phase:'home',match:null,completedRoundResult:null},{type:'start',settings:defaultBotSettings([]),questions:[{id:'test',prompt:'Test',options:['a','b','c','d'],correctIndex:0}]})
 const match = state.match!
 match.attacker = 'you'; match.defender = 'alex'; match.target = {row:1,col:0,owner:'alex'}
 match.numericQuestion = {id:'n1',prompt:'One',answer:42}
 match.numericQuestions = [{id:'n1',prompt:'One',answer:42},{id:'n2',prompt:'Two',answer:50}]
 match.numericAnswers = {you:attackerAnswer,alex:defenderAnswer,marina:null}
 state = reducer({...state,phase:'battle-number'},{type:'finish-number'})
 expect(state.phase).toBe('battle-number')
 expect(state.match?.numericQuestion.id).toBe('n2')
 expect(state.match?.numericAnswers).toEqual({you:null,alex:null,marina:null})
 expect(state.match?.battleRound).toBe(match.battleRound)
 expect(state.match?.arena).toEqual(match.arena)
 expect(state.match?.scores).toEqual(match.scores)
})

it.each([[1,7],[2,7],[1,19],[2,19],[1,37],[2,37]] as const)('finishes the bot match with %i opponents on %i cells', (opponents, arenaSize) => {
 let finalRounds = 0
 let state = reducer({phase:'home',match:null,completedRoundResult:null},{type:'start',settings:{...defaultBotSettings([]),opponents,arenaSize},questions:[{id:'test',prompt:'Test',options:['a','b','c','d'],correctIndex:0}]})
 for(let step=0;state.phase !== 'results' && step<200;step++) {
  const m=state.match!
  for (const id of m.playerIds) expect(m.scores[id]).toBe(100 * m.arena.filter(cell => cell.owner === id).length)
  switch(state.phase) {
   case 'expansion':
    for(const id of m.playerIds) state=reducer(state,{type:'answer-expansion',id,pick:m.expansionQuestion.correctIndex,answeredAt:step})
    state=reducer(state,{type:'finish-expansion'});break
   case 'expansion-review': state=reducer(state,{type:'finish-expansion-review'});break
   case 'expansion-between': state=reducer(state,{type:'finish-expansion-between'});break
   case 'expansion-capture': {
    if(m.pendingCapture) {
     const {getAvailableCells}=arenaHelpers
     const [row,col]=[...getAvailableCells(m.arena,m.pendingCapture)][0].split(':').map(Number)
     state=reducer(state,{type:'capture-expansion',row,col})
    }
    state=reducer(state,{type:'finish-expansion-review'});break
   }
   case 'expansion-final': {
    finalRounds++
    expect(m.arena.filter(c => !c.owner)).toHaveLength(1)
    const last = m.arena.find(c => !c.owner)!
    const order = [...m.playerIds].reverse()
    const exactTie = arenaSize === 7
    for(const [index,id] of order.entries()) {
     const value = m.finalQuestion.answer + (exactTie ? 0 : order.length - index)
     state = reducer(state,{type:'answer-final',id,value,answeredAt:step + index})
    }
    expect(state.match!.arena.find(c => c.row===last.row && c.col===last.col)?.owner).toBe(exactTie ? order[0] : order.at(-1))
    expect(state.phase).toBe('battle-select')
    break
   }
   case 'battle-select': {
    const target=arenaHelpers.getAttackTargets(m.arena,m.attacker)[0]
    state=reducer(state,{type:'select-attack',row:target.row,col:target.col})
    expect(state.phase).toBe('battle-approach');break
   }
   case 'battle-approach': state=reducer(state,{type:'finish-battle-approach'});break
   case 'battle-warmup':
    state=reducer(state,{type:'answer-warmup',id:m.attacker,pick:(m.warmupQuestion.correctIndex+1)%4})
    state=reducer(state,{type:'answer-warmup',id:m.defender!,pick:m.warmupQuestion.correctIndex})
    expect(state.phase).toBe('battle-result');break
   case 'battle-result': state=reducer(state,{type:'finish-battle-result'});break
   default: throw new Error(`Unexpected phase ${state.phase}`)
  }
 }
 expect(finalRounds).toBe(1)
 expect(state.phase).toBe('results')
 expect(state.match?.battleRound).toBe(opponents===1?8:9)
 expect(state.match?.arena.every(cell=>cell.owner)).toBe(true)
})
import * as arenaHelpers from './arena'

it('ignores spectator submissions during both stages of a bot duel', () => {
 const state = reducer({phase:'home',match:null,completedRoundResult:null},{type:'start',settings:defaultBotSettings([]),questions:[{id:'test',prompt:'Test',options:['a','b','c','d'],correctIndex:0}]})
 const match = state.match!
 match.attacker = 'alex'
 match.defender = 'marina'
 state.phase = 'battle-warmup'
 expect(reducer(state,{type:'answer-warmup',id:'you',pick:0})).toBe(state)
 state.phase = 'battle-number'
 expect(reducer(state,{type:'answer-number',id:'you',value:42})).toBe(state)
})

function finishWith(owners: ('you' | 'alex' | 'marina')[]) {
 const state = reducer({ phase:'home', match:null, completedRoundResult:null }, {
  type:'start', settings:defaultBotSettings([]),
  questions:[{ id:'test', prompt:'Test', options:['a','b','c','d'], correctIndex:0 }],
 })
 const match = state.match!
 match.arena = owners.map((owner, col) => ({ owner, col, row:0 }))
 match.battleRound = 8
 match.mcStats.you = { correct:10, total:10 }
 match.mcStats.alex = { correct:0, total:10 }
 return reducer({ ...state, phase:'battle-result' }, { type:'finish-battle-result' })
}

it('does not break a tie for second place', () => {
 const state = finishWith(['you','you','alex','alex','marina','marina','marina'])
 expect(state.phase).toBe('results')
 expect(state.match?.winnerId).toBe('marina')
})

it('only the leaders can decide the match, regardless of earlier accuracy', () => {
 let state = finishWith(['you','you','you','alex','alex','alex','marina'])
 expect(state.match?.tiebreak?.ids).toEqual(['you','alex'])
 const correct = state.match!.warmupQuestion.correctIndex
 expect(reducer(state,{ type:'answer-tie', id:'marina', value:correct })).toBe(state)
 state = reducer(state,{ type:'answer-tie', id:'alex', value:correct })
 state = reducer(state,{ type:'answer-tie', id:'you', value:(correct + 1) % 4 })
 expect(state.phase).toBe('tiebreak-review')
 state = reducer(state,{ type:'advance-tie' })
 expect(state.phase).toBe('results')
 expect(state.match?.winnerId).toBe('alex')
 expect(state.match?.scores).toEqual({ you:300, alex:300, marina:100 })
})

it('keeps only the best players and repeats tied numeric questions without a speed bonus', () => {
 let state = finishWith(['you','alex','marina'])
 const original = state.match!.arena
 const correct = state.match!.warmupQuestion.correctIndex
 for (const id of ['alex','marina','you'] as const) {
  state = reducer(state,{ type:'answer-tie', id, value:id === 'you' ? (correct+1)%4 : correct })
 }
 state = reducer(state,{ type:'advance-tie' })
 expect(state.match?.tiebreak?.ids).toEqual(['alex','marina'])
 for (const delta of [0,2]) {
  const target = state.match!.numericQuestion.answer
  state = reducer(state,{ type:'answer-tie', id:'alex', value:target-delta })
  state = reducer(state,{ type:'answer-tie', id:'marina', value:target+delta })
  state = reducer(state,{ type:'advance-tie' })
  expect(state.phase).toBe('tiebreak')
 }
 expect(state.match?.tiebreak?.round).toBe(4)
 state = reducer(state,{ type:'answer-tie', id:'marina', value:42 })
 state = reducer(state,{ type:'finish-tie' })
 state = reducer(state,{ type:'advance-tie' })
 expect(state.match?.winnerId).toBe('marina')
 expect(state.match?.arena).toBe(original)
})
