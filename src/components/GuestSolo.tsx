import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, Plus, Edit3, SendHorizontal, Square, Trash2, BookOpen } from 'lucide-react'
import { api, stream } from '../api'
import { labels, type T, type Key } from '../i18n'
import type { Character, Version } from '../domain/state'
import type { Mode, Provider } from '../domain/capabilities'
import { Choice, Icon, Mark, Portrait } from './Controls'
import { Prose } from './Prose'
type Model = { provider: Provider; id: string; modes: Mode[]; contextLength: number }
type Catalog = { characters: Character[]; models: Model[] }
type Message = Version & { role: 'assistant' | 'user' }
type Scene = {
  characterId: string
  provider: Provider
  model: string
  thinkingMode: Mode
  budget: number
  name: string
  persona: string
  messages: Message[]
}
const key = 'lorekeeper:guest:solo:v1'
function saved(): Scene[] {
  try {
    const list = JSON.parse(localStorage.getItem(key) || '[]')
    return Array.isArray(list) ? list.filter((x) => x && Array.isArray(x.messages) && typeof x.name === 'string') : []
  } catch {
    return []
  }
}
function Setup({ t, catalog, play }: { t: T; catalog: Catalog; play: (s: Scene) => void }) {
  const { characters, models } = catalog
  const [card, pick] = useState(characters[0]),
    [model, choose] = useState(models[0])
  const [mode, setMode] = useState<Mode>('auto'),
    [budget, limit] = useState(1024)
  const [name, setName] = useState(''),
    [persona, describe] = useState('')
  function select(m: Model) {
    choose(m)
    setMode('auto')
  }
  if (!card || !model) return <p className="warning">{t(card ? 'noGuestModels' : 'chooseCharacter')}</p>
  function begin() {
    const greeting = card.first_mes?.replaceAll('{{char}}', card.name).replaceAll('{{user}}', name.trim())
    play({
      characterId: card.id,
      name: name.trim(),
      persona,
      model: model.id,
      provider: model.provider,
      thinkingMode: mode,
      budget,
      messages: greeting ? [{ role: 'assistant', text: greeting }] : []
    })
  }
  return (
    <div className="soloSetup">
      <div>
        <div className="cover">{card.avatar ? <img src={card.avatar} alt="" /> : <Mark />}</div>
        <Choice
          translate={t}
          label={t('speaker')}
          value={card.id}
          options={characters.map((p) => [p.id, p.name])}
          onChange={(id) => pick(characters.find((p) => p.id === id)!)}
        />
        <p>{card.tagline || card.description}</p>
      </div>
      <div>
        <label>
          {t('name')}
          <input maxLength={64} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          {t('persona')}
          <textarea
            maxLength={1500}
            placeholder={t('optField')}
            value={persona}
            onChange={(e) => describe(e.target.value)}
          />
        </label>
        <Choice
          translate={t}
          label={t('provider')}
          value={model.provider}
          options={[...new Set(models.map((m) => m.provider))]}
          onChange={(v) => select(models.find((m) => m.provider === v)!)}
        />
        <Choice
          translate={t}
          search
          label={t('model')}
          value={model.id}
          options={models.filter((m) => m.provider === model.provider).map((m) => m.id)}
          onChange={(id) => select(models.find((m) => m.id === id && m.provider === model.provider)!)}
        />
        <Choice
          translate={t}
          label={t('mode')}
          value={mode}
          options={model.modes.map((v) => [v, t(v)])}
          onChange={(v) => setMode(v as Mode)}
        />
        {mode === 'budget' && (
          <label>
            {t('budget')}
            <input type="number" min={1} max={8192} value={budget} onChange={(e) => limit(+e.target.value)} />
          </label>
        )}
        <button className="primary" disabled={!name.trim() || budget < 1 || budget > 8192} onClick={begin}>
          {t('playSolo')}
        </button>
      </div>
    </div>
  )
}
export function GuestSolo({ t, language, back }: { t: T; language: ReactNode; back: () => void }) {
  const [catalog, set] = useState<Catalog>(),
    [list, store] = useState(saved),
    [index, open] = useState(-1)
  const scene = list[index],
    card = catalog?.characters.find((p) => p.id === scene?.characterId)
  const [notice, show] = useState<Key>(),
    [draft, write] = useState(''),
    [live, setLive] = useState<Message>()
  const [edit, select] = useState(-1),
    [revision, revise] = useState('')
  const controller = useRef<AbortController | null>(null),
    scroll = useRef<HTMLDivElement>(null)
  function error(e: unknown) {
    show(e instanceof Error && Object.hasOwn(labels.en, e.message) ? (e.message as Key) : 'providerError')
  }
  useEffect(() => {
    api('guest/catalog').then(set).catch(error)
    return () => controller.current?.abort()
  }, [])
  useLayoutEffect(() => {
    const el = scroll.current
    if (el) el.scrollTop = el.scrollHeight
  }, [scene?.messages.length, live?.text, live?.thought, index])
  function persist(next: Scene[]) {
    store(next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      show('storageIssue')
    }
  }
  function save(messages: Message[]) {
    persist(list.map((s, i) => (i === index ? { ...s, messages } : s)))
  }
  async function generate(messages: Message[]) {
    if (controller.current) return
    show(undefined)
    save(messages)
    select(-1)
    const ac = (controller.current = new AbortController())
    const answer: Message = { role: 'assistant', text: '' }
    setLive(answer)
    try {
      await stream(
        'guest/generate' + (location.hostname.endsWith('.trycloudflare.com') ? '?buffer=1' : ''),
        { ...scene, messages: messages.slice(-150).map(({ role, text }) => ({ role, text })) },
        (event, data) => {
          if (event === 'thought_delta') answer.thought = (answer.thought ?? '') + data
          if (event === 'delta') answer.text += data
          if (event === 'meta') answer.reasoningHidden = true
          setLive({ ...answer })
        },
        ac.signal
      )
    } catch (e) {
      if (!ac.signal.aborted) error(e)
    } finally {
      if (answer.text || answer.thought) save([...messages, answer])
      setLive(undefined)
      controller.current = null
    }
  }
  function submit() {
    if (!draft.trim() || controller.current) return
    void generate([...scene.messages, { role: 'user', text: draft.trim() }])
    write('')
  }
  function change(i: number) {
    select(-1)
    show(undefined)
    open(i)
    write('')
  }
  const exit = (
    <button className="ghost" onClick={back}>
      <ArrowLeft />
      {t('goGroup')}
    </button>
  )
  if (!scene || !card)
    return (
      <main className="gate">
        <div className="gatePanel soloGate">
          <div className="gateBrand">
            <BookOpen />
            {t('soloRP')}
            {language}
          </div>
          {notice && <p className="warning">{t(notice)}</p>}
          {catalog && (
            <Setup
              t={t}
              catalog={catalog}
              play={(s) => {
                change(0)
                persist([s, ...list])
              }}
            />
          )}
          {list.map((s, i) => {
            const character = catalog?.characters.find((p) => p.id === s.characterId)
            return (
              <div className="savedSolo" key={i}>
                <button disabled={!character} onClick={() => change(i)}>
                  {t('resumeSolo')} · {character?.name || s.characterId} / {s.name}
                </button>
                <Icon
                  title={t('remove')}
                  onClick={() => {
                    if (confirm(t('confirm'))) persist(list.filter((_, j) => i !== j))
                  }}
                >
                  <Trash2 />
                </Icon>
              </div>
            )
          })}
          {exit}
        </div>
      </main>
    )
  const lines = live ? [...scene.messages, live] : scene.messages
  return (
    <main className="reading guestSolo">
      <header>
        <Portrait person={card} />
        <div className="headline">
          <h2>{card.name}</h2>
          <div className="metadata">
            <span>{scene.model}</span>
            <small>{t(scene.thinkingMode)}</small>
          </div>
        </div>
        <button disabled={!!live} onClick={() => change(-1)}>
          <Plus />
          {t('newSolo')}
        </button>
        {exit}
        {language}
      </header>
      <div className="scroll" ref={scroll}>
        <div className="timeline">
          <div className="chapter">✦　{t('soloRP')}　✦</div>
          {lines.map((m, i) => {
            const ai = m.role === 'assistant'
            return (
              <article className={m.role + (m === live ? ' live' : '')} key={i}>
                <Portrait person={ai ? card : undefined} />
                <div className="body">
                  <div className="byline">
                    <b>{ai ? card.name : scene.name}</b>
                    {ai && (
                      <small>
                        {t('ai')} · {scene.model.split('/').pop()}
                      </small>
                    )}
                    {!live && (
                      <div className="actions">
                        <Icon
                          title={t('editTurn')}
                          onClick={() => {
                            select(i)
                            revise(m.text)
                          }}
                        >
                          <Edit3 />
                        </Icon>
                      </div>
                    )}
                  </div>
                  {m.reasoningHidden && <small>{t('reasoningHidden')}</small>}
                  {m.thought && (
                    <details className="groupVeil">
                      <summary>✧　{t('veil')}</summary>
                      <p>{m.thought}</p>
                    </details>
                  )}
                  {edit !== i ? (
                    <Prose text={m.text || '…'} />
                  ) : (
                    <>
                      <textarea value={revision} maxLength={16000} onChange={(e) => revise(e.target.value)} rows={4} />
                      <div className="soloActions">
                        <button onClick={() => select(-1)}>{t('cancel')}</button>
                        <button
                          disabled={!revision.trim()}
                          onClick={() => {
                            save(scene.messages.map((x, j) => (i === j ? { ...m, text: revision } : x)))
                            select(-1)
                          }}
                        >
                          {t('save')}
                        </button>
                        {!ai && (
                          <button
                            className="primary"
                            disabled={!revision.trim()}
                            onClick={() => generate([...scene.messages.slice(0, i), { ...m, text: revision }])}
                          >
                            {t('saveAndRegen')}
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      </div>
      <div className="ground">
        {notice && (
          <p className="warning" role="alert">
            {t(notice)}
          </p>
        )}
        <div className="composer">
          <textarea
            placeholder={t('write')}
            maxLength={16000}
            value={draft}
            onChange={(e) => write(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                submit()
              }
            }}
          />
          <div className="tools">
            <small>{t('soloLocal')}</small>
            <button
              className="primary"
              disabled={!live && !draft.trim()}
              onClick={() => (live ? controller.current?.abort() : submit())}
            >
              {live ? (
                <>
                  <Square />
                  {t('stop')}
                </>
              ) : (
                <>
                  {t('send')}
                  <SendHorizontal />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </main>
  )
}
