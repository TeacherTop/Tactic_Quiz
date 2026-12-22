export const NICK_LIMIT = 16
export function normalizeNickname(value: string) {
  return value.normalize('NFC').replace(/\s+/gu, ' ').trim()
}

export function validNickname(value: string) {
  return value.length <= NICK_LIMIT && /[\p{L}\p{N}]/u.test(value) && /^[\p{L}\p{M}\p{N} ._-]+$/u.test(value)
}
