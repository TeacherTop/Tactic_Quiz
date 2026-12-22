import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

type Question = {
  id: string
  question: string
  correct_answer: string
  incorrect_answers: string[]
  answers: string[]
}

const dir = new URL('../question_bank/question_text/', import.meta.url)
const files = readdirSync(dir).filter(name => name.endsWith('.json'))
const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replaceAll('ё', 'е')
  .replace(/[«»"“”]/gu, '').replace(/\s+/gu, ' ').trim()

const words = (s: string) => ' ' + s.replace(/[^\p{L}\p{N}+#]+/gu, ' ').trim() + ' '

it('keeps unique IDs and four consistent choices across the full multiple-choice bank', () => {
  const ids = new Set<string>()
  for (const file of files) {
    const rows: Question[] = JSON.parse(readFileSync(new URL(file, dir), 'utf8'))
    for (const q of rows) {
      expect(ids.has(q.id), q.id).toBe(false)
      ids.add(q.id)
      expect(q.answers, q.id).toEqual([q.correct_answer, ...q.incorrect_answers])
      const choices = q.answers.map(normalize)
      expect(choices, q.id).toHaveLength(4)
      expect(choices, q.id).not.toContain('')
      expect(new Set(choices).size, q.id).toBe(4)
      // A literal copy of the complete answer is a hint. Skip short symbols and numbers.
      const answer = normalize(q.correct_answer)
      if (answer.length < 3 || !/\p{L}/u.test(answer)) continue
      expect(words(normalize(q.question)), q.id).not.toContain(words(answer))
    }
  }
  expect(ids.size).toBeGreaterThanOrEqual(4000)
})
