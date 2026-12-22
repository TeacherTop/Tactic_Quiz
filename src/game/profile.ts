import { normalizeNickname, validNickname } from '../../shared/profile'

export type Profile = { nickname: string; avatar: number }
export const PROFILE_KEY = 'blizhe-profile-v1'
export const AVATARS = ['Лис', 'Медведь', 'Лев']

export function readProfile(): Profile {
  try {
    const data = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? '{}')
    const name = typeof data.nickname === 'string' ? normalizeNickname(data.nickname) : ''
    return {
      nickname: validNickname(name) ? name : '',
      avatar: Number.isInteger(data.avatar) && AVATARS[data.avatar] ? data.avatar : 0,
    }
  } catch {
    return { nickname: '', avatar: 0 }
  }
}

export function recentForm(entries: { winnerId: string }[]) {
  const wins = entries.slice(0, 10).map(entry => entry.winnerId === 'you')
  const firstLoss = wins.indexOf(false)
  return { wins, streak: firstLoss < 0 ? wins.length : firstLoss }
}
