import { useState } from 'react'
import { AVATARS, PROFILE_KEY, recentForm, type Profile } from '../game/profile'
import { NICK_LIMIT, normalizeNickname, validNickname } from '../../shared/profile'
import { PLAYERS } from '../game/players'
import { GameHeading, BadgeIcon } from './GameHeading'
import { Character } from './Character'

type Props = {
  profile: Profile
  stats: { games: number; wins: number; mcAnswered: number; mcCorrect: number; numericAnswered: number }
  history: { winnerId: string }[]
  onSave: (profile: Profile) => void
  onBack: () => void
  onHistory: () => void
}

export function ProfileScreen({ profile, stats, history, onSave, onBack, onHistory }: Props) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(profile)
  const [error, setError] = useState('')
  const { wins, streak } = recentForm(history)
  const accuracy = stats.mcAnswered ? Math.round(stats.mcCorrect * 100 / stats.mcAnswered) : null
  const rate = stats.games ? Math.round(stats.wins * 100 / stats.games) : null
  const avatar = editing ? draft.avatar : profile.avatar
  const badges = [
    { icon:'wins', title:'Первая победа', count:stats.wins, goal:1 },
    { icon:'accuracy', title:'Знаток', count:stats.mcCorrect, goal:100 },
    { icon:'games', title:'Ветеран', count:stats.games, goal:50 },
  ] as const
  function save() {
    const nickname = normalizeNickname(draft.nickname)
    if (!validNickname(nickname)) return setError('Используй буквы или цифры. Допустимы пробел, точка, дефис и подчёркивание.')
    const next = { ...draft, nickname }
    try { localStorage.setItem(PROFILE_KEY, JSON.stringify(next)) }
    catch { return setError('Не удалось сохранить профиль. Проверь доступ к памяти устройства.') }
    onSave(next)
    setEditing(false)
  }
  return <section className="profile-screen">
    <GameHeading title="Мой профиль" onBack={editing ? () => setEditing(false) : onBack} backLabel={editing ? 'Отменить' : 'Главное меню'} />
    <div className="profile-banner">
      <div className="profile-face"><Character color={PLAYERS[avatar].accent}/></div>
      <div className="profile-id">
        <small>{editing ? 'Редактирование' : 'Игрок'}</small>
        <h3>{(editing ? draft : profile).nickname || 'Без ника'}</h3>
        {!editing && <button type="button" onClick={() => { setDraft(profile); setError(''); setEditing(true) }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="M4 16 17 3l4 4L8 20l-5 1ZM14 6l4 4"/></svg>
          {profile.nickname ? 'Изменить профиль' : 'Выбрать ник'}
        </button>}
      </div>
    </div>
    {editing ? <form className="profile-sheet profile-editor" onSubmit={event => {event.preventDefault(); save()}}>
      <label htmlFor="nickname">Ник в игре <small>{draft.nickname.length} / {NICK_LIMIT}</small></label>
      <input id="nickname" autoComplete="nickname" placeholder="Введи ник" value={draft.nickname} maxLength={NICK_LIMIT}
        onChange={event => { setError(''); setDraft({ ...draft, nickname:event.target.value }) }} />
      <p>Этот ник увидят другие игроки в комнате.</p>
      <h3>Аватар профиля</h3>
      <div className="profile-avatars">{AVATARS.map((title,i) =>
        <button type="button" key={title} aria-pressed={draft.avatar === i} onClick={() => setDraft({ ...draft, avatar:i })}>
          <Character color={PLAYERS[i].accent}/>{title}
        </button>)}</div>
      {error && <p role="alert">{error}</p>}
      <div className="profile-actions">
        <button type="button" onClick={() => setEditing(false)}>Отмена</button>
        <button type="submit">Сохранить</button>
      </div>
    </form> : <>
      <div className="profile-sheet">
        <h3>Матчи с ботами</h3>
        <div className="profile-totals">
          <div><strong>{stats.games}</strong>Матчи</div>
          <div><strong>{stats.wins}</strong>Победы</div>
          <div><strong>{rate === null ? '—' : rate+'%'}</strong>Доля побед</div>
        </div>
        <div className="profile-row"><span>Точность ответов</span><b>{accuracy === null ? '—' : accuracy+'%'}</b></div>
        <div className="profile-meter"><i style={{width:(accuracy ?? 0)+'%'}}/></div>
        <div className="profile-row"><small>Верно в вопросах с вариантами</small><b>{stats.mcCorrect} / {stats.mcAnswered}</b></div>
        <div className="profile-row"><small>Числовых ответов</small><b>{stats.numericAnswered}</b></div>
      </div>
      <div className="profile-sheet">
        <div className="profile-row"><h3>Последние игры</h3>{streak > 1 && <b>{streak === 10 ? '10+' : streak} побед подряд</b>}</div>
        {wins.length ? <div className="profile-form">{wins.slice().reverse().map((win,i) =>
          <span key={i} className={win ? 'won' : ''} aria-label={win ? 'Победа' : 'Поражение'}>{win ? 'В' : 'П'}</span>)}</div>
          : <p>История матчей на этом устройстве пока пуста.</p>}
        <button type="button" className="profile-history" onClick={onHistory}>История игр <span aria-hidden="true">→</span></button>
      </div>
      <div className="profile-sheet">
        <div className="profile-row"><h3>Достижения</h3><b>{badges.filter(b => b.count >= b.goal).length} / {badges.length}</b></div>
        <div className="profile-badges">{badges.map(b => <div key={b.title} className={b.count >= b.goal ? 'earned' : ''}>
          <i><BadgeIcon kind={b.icon}/></i><strong>{b.title}</strong>
          <small>{b.count >= b.goal ? 'Открыто' : Math.min(b.count,b.goal)+' / '+b.goal+' '+(b.icon === 'wins' ? 'победа' : b.icon === 'games' ? 'матчей' : 'верных')}</small>
        </div>)}</div>
      </div>
      <p className="profile-foot">Профиль и статистика хранятся на этом устройстве.</p>
    </>}
  </section>
}
