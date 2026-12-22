import { afterEach, expect, it, vi } from 'vitest'
import { normalizeNickname, validNickname } from '../../shared/profile'
import { readProfile, recentForm } from './profile'

afterEach(() => vi.unstubAllGlobals())

it('accepts a short Cyrillic nickname and rejects empty, invalid or oversized names', () => {
  expect(normalizeNickname('  Лис   07 ')).toBe('Лис 07')
  expect(validNickname('Лис_07')).toBe(true)
  for (const bad of ['   ', '...', '<b>', 'а'.repeat(17)]) expect(validNickname(bad)).toBe(false)
})

it('recovers from invalid and missing settings', () => {
  const getItem = vi.fn().mockReturnValueOnce('{').mockReturnValueOnce('{"avatar":12,"nickname":"Аня"}')
  vi.stubGlobal('localStorage', { getItem })
  expect(readProfile()).toEqual({ nickname:'', avatar:0 })
  expect(readProfile()).toEqual({ nickname:'Аня', avatar:0 })
})

it('counts wins starting with the newest match and displays at most ten', () => {
  const history = Array.from({length:12}, (_,i) => ({ winnerId:i === 3 ? 'alex' : 'you' }))
  expect(recentForm(history).wins).toHaveLength(10)
  expect(recentForm(history).streak).toBe(3)
  expect(recentForm([]).streak).toBe(0)
})
