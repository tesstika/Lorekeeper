import { DiceButton, DiceStage, RollCards } from './Dice'
import { rollText } from '../domain/dice'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  Brain,
  SlidersHorizontal,
  PanelRightClose,
  ArrowLeft,
  Plus,
  Edit3,
  SendHorizontal,
  Square,
  Trash2,
  BookOpen
} from 'lucide-react'
import { api, stream } from '../api'
import { labels, type T, type Key } from '../i18n'
import { createId, type Character, type Version, type Person, type Preset } from '../domain/state'
import { GuestLibrary, chiaroscuro } from './GuestLibrary'
import type { Mode, Provider } from '../domain/capabilities'
import { modelOptions, shortKeys } from './Inspector'
import { useDecision, usePictures, Pictures } from './SceneTools'
import { Choice, Icon, Mark, Portrait, Range } from './Controls'
import { Prose } from './Prose'
type Model = {
  provider: Provider
  id: string
  modes: Mode[]
  contextLength: number
  supportsThinking: boolean
  supportsVision: boolean
  maxCompletion?: number
}
type Catalog = { characters: Character[]; models: Model[]; providers: { provider: Provider; ready: boolean }[] }
type Message = Version & { role: 'assistant' | 'user'; images?: string[] }
type Settings = {
  provider: Provider
  model: string
  thinkingMode: Mode | 'twoPass'
  budget: number
  temperature?: number
  maxTokens?: number
  contextBudget?: number
}
type Scene = Settings & { characterId: string; name: string; persona: Person; preset: Preset; messages: Message[] }
function current(c: Catalog, s: Settings) {
  return c.models.find((m) => m.provider === s.provider && m.id === s.model)
}
function usable(c: Catalog, s: Settings) {
  return !!current(c, s) && c.providers.some((p) => p.provider === s.provider && p.ready)
}
function Generation({
  t,
  catalog: c,
  settings: s,
  update,
  library,
  setup = false,
  quick = false
}: {
  t: T
  catalog: Catalog
  settings: Settings
  update: (p: Partial<Settings>) => void
  library?: ReactNode
  setup?: boolean
  quick?: boolean
}) {
  const models = c.models.filter((m) => m.provider === s.provider)
  const model = current(c, s)
  const ready = c.providers.find((p) => p.provider === s.provider)?.ready
  const mode = s.thinkingMode
  const modes = model?.modes ?? []
  const toggle = (
    <button
      className="twoPass"
      aria-pressed={mode === 'twoPass'}
      onClick={() => update({ thinkingMode: mode === 'twoPass' ? 'auto' : 'twoPass' })}
    >
      <i />
      {t('twoPass')}
    </button>
  )
  const picker = (
    <Choice
      compact={quick}
      translate={t}
      stacked
      label={t('mode')}
      value={mode}
      options={modes.map((m) => [m, t(m)])}
      onChange={(v) => update({ thinkingMode: v as Mode })}
    />
  )
  if (quick)
    return model ? (
      <div className="quick">
        <Brain />
        {model.supportsThinking ? picker : toggle}
      </div>
    ) : null
  const rows =
    modes.length > 5 ? [modes.slice(0, Math.ceil(modes.length / 2)), modes.slice(Math.ceil(modes.length / 2))] : [modes]
  const max = Math.min(16384, model?.maxCompletion ?? 16384)
  const ctx = model?.contextLength ?? 0
  const fmt = (n: number) => n.toLocaleString(document.documentElement.lang)
  const sizes = [8192, 16384, 32768, 65536, 131072, 262144, 524288, 1048576].filter((n) => n < ctx)
  return (
    <>
      <Choice
        translate={t}
        stacked
        label={t('provider')}
        value={s.provider}
        options={c.providers.map((p) => [p.provider, p.provider, p.ready ? undefined : t('notConfigured')])}
        onChange={(provider) =>
          update({
            provider: provider as Provider,
            contextBudget: undefined,
            model: c.models.find((m) => m.provider === provider)?.id ?? '',
            thinkingMode: 'auto'
          })
        }
      />
      {!ready ? (
        <small role="status" className="localHint">
          {t('notConfigured')}
        </small>
      ) : (
        !models.length && <small className="localHint">{t('noGuestModels')}</small>
      )}
      {!!models.length && (
        <Choice
          stacked
          translate={t}
          search
          label={t('model')}
          value={s.model}
          options={modelOptions(models, t)}
          onChange={(model) => update({ model, contextBudget: undefined, thinkingMode: 'auto' })}
        />
      )}
      {model && (
        <>
          {!setup && (
            <small className="modelTags">
              {model.contextLength.toLocaleString()} {t('tokens')}
              {model.supportsVision && ' · ' + t('vision')}
              {model.supportsThinking && ' · ' + t('thinking')}
            </small>
          )}
          {!setup && (
            <Choice
              translate={t}
              stacked
              label={t('contextBudget')}
              value={String(s.contextBudget ?? '')}
              options={[
                ['', t('auto') + ' · ' + fmt(ctx)],
                ...[...sizes, ctx].map((n) => [String(n), fmt(n)] as [string, string])
              ]}
              onChange={(v) => update({ contextBudget: Number(v) || undefined })}
            />
          )}
          {library}
          {!model.supportsThinking ? (
            toggle
          ) : setup ? (
            picker
          ) : (
            <>
              <div className="caption">
                <Brain />
                {t('mode')}
              </div>
              <div className="segments" role="group" aria-label={t('mode')}>
                {rows.map((row, i) => (
                  <div key={i} className="segmentRow">
                    {row.map((v) => (
                      <button
                        key={v}
                        title={t(v)}
                        data-mode={v}
                        aria-pressed={mode === v}
                        onClick={() => update({ thinkingMode: v })}
                      >
                        {t(shortKeys[v] ?? v)}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </>
          )}
          {mode === 'budget' && (
            <Range label={t('budget')} min={1} max={8192} value={s.budget} onChange={(budget) => update({ budget })} />
          )}
          {!setup && (
            <>
              <Range
                label={t('temperature')}
                step={0.01}
                max={2}
                value={s.temperature ?? 0.85}
                display={(s.temperature ?? 0.85).toFixed(2)}
                onChange={(temperature) => update({ temperature })}
              />
              <Range
                label={t('maxTokens')}
                min={Math.min(64, max)}
                step={64}
                max={max}
                value={Math.min(max, s.maxTokens ?? 2048)}
                onChange={(maxTokens) => update({ maxTokens })}
              />
            </>
          )}
        </>
      )}
    </>
  )
}
const key = 'lorekeeper:guest:solo:v1'
function saved(): Scene[] {
  try {
    const list = JSON.parse(localStorage.getItem(key) || '[]')
    if (!Array.isArray(list)) return []
    return list
      .filter((x) => x && Array.isArray(x.messages) && typeof x.name === 'string')
      .map((scene: Scene) => ({
        ...scene,
        persona:
          typeof scene.persona === 'string'
            ? { id: createId(), name: scene.name, description: scene.persona }
            : scene.persona,
        preset: scene.preset ?? chiaroscuro,
        maxTokens: Math.max(64, Math.min(16384, Math.round((scene.maxTokens ?? 2048) / 64) * 64))
      }))
  } catch {
    return []
  }
}
function Setup({ t, catalog, play }: { t: T; catalog: Catalog; play: (s: Scene) => void }) {
  const { characters, models } = catalog
  const [card, pick] = useState(characters[0])
  const [settings, set] = useState<Settings>(() => {
    const model = models.find((m) => catalog.providers.some((p) => p.provider === m.provider && p.ready))
    return {
      provider: model?.provider ?? catalog.providers[0].provider,
      model: model?.id ?? models[0]?.id ?? '',
      thinkingMode: 'auto',
      budget: 1024,
      temperature: 0.85,
      maxTokens: 2048
    }
  })
  const [name, setName] = useState(''),
    [persona, describe] = useState('')
  if (!card) return <p className="warning">{t('chooseCharacter')}</p>
  function begin() {
    const greeting = card.first_mes?.replaceAll('{{char}}', card.name).replaceAll('{{user}}', name.trim())
    play({
      characterId: card.id,
      name: name.trim(),
      persona: { id: createId(), name: name.trim(), description: persona },
      preset: chiaroscuro,
      ...settings,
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
        <Generation
          setup
          t={t}
          catalog={catalog}
          settings={settings}
          update={(patch) => set({ ...settings, ...patch })}
        />
        <button className="primary" disabled={!name.trim() || !usable(catalog, settings)} onClick={begin}>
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
    [rolling, setRolling] = useState(false),
    [live, setLive] = useState<Message>()
  const [edit, select] = useState(-1),
    [revision, revise] = useState('')
  const controller = useRef<AbortController | null>(null),
    scroll = useRef<HTMLDivElement>(null)
  const { ask, dialog } = useDecision(t)
  const [right, toggle] = useState(innerWidth >= 1200)
  const pictures = usePictures(t, 'guest', show, !!live)
  const ready = !!catalog && !!scene && usable(catalog, scene)
  function update(patch: Partial<Scene>) {
    if (!controller.current) persist(list.map((s, i) => (i === index ? { ...s, ...patch } : s)))
  }
  useEffect(() => {
    const wide = matchMedia('(min-width:1200px)')
    const resize = () => toggle(wide.matches)
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape' && !wide.matches && !document.querySelector('[role=dialog],[data-choice-portal]'))
        toggle(false)
    }
    wide.addEventListener('change', resize)
    document.addEventListener('keydown', escape)
    return () => {
      wide.removeEventListener('change', resize)
      document.removeEventListener('keydown', escape)
    }
  }, [])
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
    if (rolling || controller.current || !ready) return
    show(undefined)
    save(messages)
    select(-1)
    const ac = (controller.current = new AbortController())
    const answer: Message = { role: 'assistant', text: '' }
    setLive(answer)
    try {
      // Bound the request independently of the size of the local transcript.
      let count = 0,
        bytes = 0
      const history = messages
        .slice(-150)
        .reverse()
        .map(({ role, text, images, rolls }) => ({
          role,
          text: [text, ...(rolls ?? []).map(rollText)].filter(Boolean).join('\n'),
          images: images?.filter((src) => ++count <= 12 && (bytes += src.length) <= 5500000)
        }))
        .reverse()
      await stream(
        'guest/generate' + (location.hostname.endsWith('.trycloudflare.com') ? '?buffer=1' : ''),
        { ...scene, messages: history },
        (event, data) => {
          if (event === 'thought_delta') answer.thought = (answer.thought ?? '') + data
          if (event === 'roll') answer.rolls = [...(answer.rolls ?? []), data]
          if (event === 'delta') answer.text += data
          if (event === 'meta') answer.reasoningHidden = true
          setLive({ ...answer })
        },
        ac.signal
      )
    } catch (e) {
      if (!ac.signal.aborted) error(e)
    } finally {
      if (answer.text || answer.thought || answer.rolls?.length) save([...messages, answer])
      setLive(undefined)
      controller.current = null
    }
  }
  function submit() {
    if ((!draft.trim() && !pictures.images.length) || pictures.busy || !ready || controller.current) return
    void generate([...scene.messages, { role: 'user', text: draft.trim(), images: pictures.images }])
    pictures.clear()
    write('')
  }
  function change(i: number) {
    pictures.clear()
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
        {dialog}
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
                    ask({
                      title: 'confirm',
                      cta: 'remove',
                      detail: 'soloWarning',
                      preview: (
                        <>
                          <Portrait person={character} />
                          <div>
                            <b>
                              {character?.name} · {s.name}
                            </b>
                            <small>
                              {t('messageCount')} {s.messages.length}
                            </small>
                          </div>
                        </>
                      ),
                      run: () => persist(list.filter((_, j) => i !== j))
                    })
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
    <div className={'roomWrap soloRoom ' + (right ? 'right' : '')}>
      <main className="reading guestSolo">
        <DiceStage scene={String(index)} rolls={scene.messages.flatMap((m) => m.rolls ?? [])} t={t}>
          <header>
            <Portrait person={card} />
            <div className="headline">
              <h2>{card.name}</h2>
              <div className="metadata">
                <span>{scene.model}</span>
                <small>{t(scene.thinkingMode)}</small>
              </div>
            </div>
            <button disabled={!!live || rolling || pictures.busy} onClick={() => change(-1)}>
              <Plus />
              {t('newSolo')}
            </button>
            {exit}
            {language}
            <Icon title={t('inspector')} aria-expanded={right} onClick={() => toggle(!right)}>
              <SlidersHorizontal />
            </Icon>
          </header>
          <div className="scroll" ref={scroll}>
            <div className="timeline">
              <div className="chapter">✦　{t('soloRP')}　✦</div>
              {lines.map((m, i) => {
                const ai = m.role === 'assistant'
                return (
                  <article className={m.role + (m === live ? ' live' : '')} key={i}>
                    <Portrait person={ai ? card : scene.persona} />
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
                      <Pictures images={m.images} t={t} />
                      {m.reasoningHidden && <small>{t('reasoningHidden')}</small>}
                      {m.thought && (
                        <details className="groupVeil">
                          <summary>✧　{t('veil')}</summary>
                          <p>{m.thought}</p>
                        </details>
                      )}
                      {m !== live && <RollCards rolls={m.rolls} t={t} />}
                      {edit !== i ? (
                        <Prose text={m.text || (m.rolls?.length ? '' : '…')} />
                      ) : (
                        <>
                          <textarea
                            value={revision}
                            maxLength={16000}
                            onChange={(e) => revise(e.target.value)}
                            rows={4}
                          />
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
              {pictures.preview}
              <textarea
                onPaste={pictures.paste}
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
                {pictures.attach}
                <DiceButton
                  key={index}
                  onBusy={setRolling}
                  t={t}
                  disabled={!!live}
                  report={error}
                  commit={(roll) => save([...scene.messages, { role: 'user', text: '', rolls: [roll] }])}
                />
                <div inert={!!live}>
                  <Generation quick t={t} catalog={catalog!} settings={scene} update={update} />
                </div>
                <small>{t('soloLocal')}</small>
                <button
                  className="primary"
                  disabled={
                    rolling || (!live && (!ready || pictures.busy || (!draft.trim() && !pictures.images.length)))
                  }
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
        </DiceStage>
      </main>
      <div className="side end" inert={!right}>
        <aside className="inspector soloInspector">
          <header>
            <SlidersHorizontal />
            <h2>{t('configuration')}</h2>
            <Icon title={t('close')} onClick={() => toggle(false)}>
              <PanelRightClose />
            </Icon>
          </header>
          <div className="inspectorBody">
            <section inert={!!live}>
              <Generation
                t={t}
                catalog={catalog!}
                settings={scene}
                update={update}
                library={
                  <GuestLibrary
                    key={index}
                    t={t}
                    persona={scene.persona}
                    preset={scene.preset}
                    storageError={() => show('storageIssue')}
                    choosePerson={(persona) => update({ persona, name: persona.name })}
                    choosePreset={(preset) =>
                      update({ preset, temperature: preset.temperature, maxTokens: preset.maxTokens })
                    }
                  />
                }
              />
            </section>
            <section className="providerList">
              <h3 className="caption">{t('providerStatus')}</h3>
              {catalog!.providers.map((p) => (
                <div key={p.provider}>
                  <span>{p.provider}</span>
                  <small className={p.ready ? 'availableProvider' : ''}>{t(p.ready ? 'ready' : 'notConfigured')}</small>
                </div>
              ))}
            </section>
          </div>
        </aside>
      </div>
      {right && <div className="shade" onClick={() => toggle(false)} />}
    </div>
  )
}
