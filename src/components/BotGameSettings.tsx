import { GameHeading } from './GameHeading'
import { Character } from './Character'
import { PLAYERS } from '../game/players'
import type { BotSettings } from '../game/botSettings'

export type TopicOption = { name: string; count: number }
export function BotGameSettings({ settings, topics, onChange, onStart, onBack }: {
  settings: BotSettings; topics: TopicOption[]; onChange: (settings: BotSettings) => void; onStart: () => void; onBack: () => void
}) {
  const {categories, difficulty, opponents} = settings
  const all = categories.length === topics.length
  return <section className="match-setup">
    <GameHeading title="Настройки игры" onBack={onBack} />
    <div className="setup-sheet">
      <fieldset><legend>Формат матча</legend>
        <div className="setup-options">
          {([1, 2] as const).map(n => <button key={n} type="button" aria-pressed={opponents === n}
            onClick={() => onChange({...settings, opponents:n})}>
            <span>{PLAYERS.slice(0,n+1).map(p => <Character key={p.id} color={p.accent}/>)}</span>
            {n === 1 ? 'Дуэль' : 'Втроём'}
          </button>)}
        </div>
      </fieldset>
      <fieldset><legend>Сложность ботов</legend>
        <div className="setup-options">
          {([['easy','Легко'],['medium','Средне'],['hard','Сложно']] as const).map(([level,label]) =>
            <button type="button" key={level} aria-pressed={difficulty === level}
              onClick={() => onChange({...settings,difficulty:level})}>{label}</button>)}
        </div>
      </fieldset>
      <div className="setup-topics">
        <h3>Темы <small>{categories.length} из {topics.length}</small></h3>
        <button type="button" onClick={() => onChange({...settings,categories: all ? [] : topics.map(t=>t.name)})}>
          {all ? 'Снять все' : 'Выбрать все'}
        </button>
      </div>
      <div className="setup-list" role="group" aria-label="Темы вопросов">
        {topics.map(({name,count}) => <label key={name}>
          <input type="checkbox" checked={categories.includes(name)}
            onChange={event => onChange({...settings,categories:event.target.checked ? [...categories,name] : categories.filter(c=>c!==name)})} />
          {name}<small title="Вопросов">{count}</small>
        </label>)}
      </div>
      <footer>
        <button type="button" className="primary" disabled={!categories.length} onClick={onStart}>
          {categories.length ? 'Начать игру' : 'Выбери хотя бы одну тему'}
        </button>
      </footer>
    </div>
  </section>
}
