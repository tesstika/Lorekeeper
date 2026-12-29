import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, PanelLeft, Plus, Users, Trash2, Sparkles } from 'lucide-react'
import { api, flush } from '../api'
import { labels, type T, type Key } from '../i18n'
import type { Lobby, Seat } from '../domain/groupPrompt'
import { providers, modes, overrideModel, type Provider } from '../domain/capabilities'
import { useStudio } from '../studio'
import { ritualEntrance } from '../motion/choreography'
import { Choice, Icon, Mark, Modal, Portrait } from './Controls'
import { RitualCrest } from './Codex'
import { modelOptions } from './Inspector'
import { SanctumCanvas } from './SanctumCanvas'
import { Stage } from './Stage'

function JoinCode({ t }: { t: T }) {
  const [code, set] = useState('')
  return (
    <form
      className="joinCode"
      onSubmit={(e) => {
        e.preventDefault()
        location.assign('/lobby/' + code)
      }}
    >
      <input
        aria-label={t('joinCode')}
        placeholder="K7M4P2"
        maxLength={6}
        value={code}
        onChange={(e) => set(e.target.value.toUpperCase().replace(/[^A-HJKMNP-Z2-9]/g, ''))}
      />
      <button disabled={code.length !== 6}>
        {t('joinCode')}
        <ArrowRight />
      </button>
    </form>
  )
}
function Avatars({ t, value, set }: { t: T; value: string; set: (v: string) => void }) {
  return (
    <div className="groupAvatars" role="group" aria-label={t('chooseAvatar')}>
      {['', '/0.webp', '/1.webp', '/2.webp'].map((src, i) => (
        <button
          type="button"
          aria-label={t('chooseAvatar') + ' ' + (i + 1)}
          key={src}
          aria-pressed={src === value}
          onClick={() => set(src)}
        >
          {src ? <img src={src} alt="" /> : <Mark />}
        </button>
      ))}
    </div>
  )
}
type Roster = Required<Pick<Seat, 'characterId' | 'model' | 'provider' | 'thinkingMode' | 'budget' | 'note'>>
function Forge({ open }: { open: (code: string) => void }) {
  const {
    s,
    snapshot: { catalog },
    c,
    t,
    show,
    error
  } = useStudio()
  const [title, setTitle] = useState(''),
    [scenario, setScenario] = useState('')
  const [capacity, setCapacity] = useState(4),
    [queue, setQueue] = useState(false),
    [busy, setBusy] = useState(false)
  const [persona, setPersona] = useState(
    s.personas.find((p) => p.id === s.defaultPersona)?.id ?? s.personas[0]?.id ?? ''
  )
  const [name, setName] = useState(''),
    [avatar, setAvatar] = useState('')
  function slot(characterId: string): Roster {
    const provider = c?.provider ?? 'OpenRouter'
    return {
      characterId,
      provider,
      model: catalog[provider].find((m) => m.id === c?.model)?.id ?? catalog[provider][0]?.id ?? '',
      thinkingMode: 'auto',
      budget: 1024,
      note: ''
    }
  }
  const [roster, setRoster] = useState(() => s.characters.slice(0, 2).map((p) => slot(p.id)))
  const free = s.characters.filter((p) => !roster.some((x) => x.characterId === p.id))
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => ritualEntrance(root.current), [])
  async function forge() {
    setBusy(true)
    try {
      await flush()
      const { code } = await api('lobbies', {
        title,
        scenario,
        maxParticipants: capacity,
        turnMode: queue ? 'queue' : 'manual',
        ...(persona ? { personaId: persona } : { host: { name, avatar } }),
        roster
      })
      show(null)
      open(code)
    } catch (e) {
      setBusy(false)
      error(e)
    }
  }
  return (
    <Modal
      title={t('forgeLobby')}
      className="groupForge"
      footer={
        <>
          <button onClick={() => show(null)}>{t('cancel')}</button>
          <button
            className="primary ritualCta"
            disabled={
              busy ||
              !title.trim() ||
              (!persona && !name.trim()) ||
              !roster.length ||
              roster.some((x) => !x.model || x.budget < 1 || x.budget > 131072)
            }
            onClick={forge}
          >
            {t('enterLobby')}
          </button>
        </>
      }
    >
      <div className="ritual" ref={root}>
        <RitualCrest />
        <div className="forgeGrid">
          <div className="forgeSetup">
            <label>
              {t('groupTitle')}
              <input maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label>
              {t('premise')}
              <textarea rows={5} maxLength={12000} value={scenario} onChange={(e) => setScenario(e.target.value)} />
            </label>
            <div className="field">
              {t('seats')}
              <div className="groupTabs">
                {[3, 4, 5].map((n) => (
                  <button
                    key={n}
                    disabled={n <= roster.length}
                    aria-pressed={capacity === n}
                    onClick={() => setCapacity(n)}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
            <Choice
              label={t('hostPersona')}
              value={persona}
              options={[['', t('customName')], ...s.personas.map((p) => [p.id, p.name] as [string, string])]}
              onChange={setPersona}
            />
            {!persona && (
              <>
                <label>
                  {t('name')}
                  <input value={name} maxLength={64} onChange={(e) => setName(e.target.value)} />
                </label>
                <Avatars t={t} value={avatar} set={setAvatar} />
              </>
            )}
            <div className="field">
              {t('director')}
              <div className="groupTabs">
                <button aria-pressed={!queue} onClick={() => setQueue(false)}>
                  {t('manual')}
                </button>
                <button aria-pressed={queue} onClick={() => setQueue(true)}>
                  {t('queue')}
                </button>
              </div>
            </div>
          </div>
          <div className="forgeRoster">
            <div className="caption">
              <Users />
              {t('groupCast')} · {roster.length + 1} / {capacity}
              <button
                className="link"
                disabled={!free.length || roster.length + 1 >= capacity}
                onClick={() => setRoster([...roster, slot(free[0].id)])}
              >
                <Plus />
                {t('addAI')}
              </button>
            </div>
            {roster.map((x, i) => {
              const character = s.characters.find((p) => p.id === x.characterId)!
              const update = (patch: Partial<Roster>) =>
                setRoster(roster.map((a, j) => (j === i ? { ...a, ...patch } : a)))
              const models = catalog[x.provider].map((m) => overrideModel(m, s.overrides[x.provider + '/' + m.id]))
              const model = models.find((m) => m.id === x.model)
              const options: Roster['thinkingMode'][] = model?.supportsThinking ? modes(model) : ['auto', 'twoPass']
              return (
                <section className="ritualCard groupSlot" key={i}>
                  <div className="slotHead">
                    <Portrait person={character} />
                    <Choice
                      compact
                      label={t('speaker')}
                      value={x.characterId}
                      options={[character, ...free].map((p) => [p.id, p.name])}
                      onChange={(characterId) => update({ characterId })}
                    />
                    <Icon
                      title={t('remove')}
                      disabled={roster.length === 1}
                      onClick={() => setRoster(roster.filter((a) => a !== x))}
                    >
                      <Trash2 />
                    </Icon>
                  </div>
                  <div className="slotFields">
                    <Choice
                      label={t('provider')}
                      options={[...providers]}
                      value={x.provider}
                      onChange={(p) =>
                        update({
                          provider: p as Provider,
                          model: catalog[p as Provider][0]?.id ?? '',
                          thinkingMode: 'auto'
                        })
                      }
                    />
                    <Choice
                      search
                      label={t('model')}
                      options={modelOptions(models, t)}
                      value={x.model}
                      onChange={(model) => update({ model, thinkingMode: 'auto' })}
                    />
                    <Choice
                      label={t('mode')}
                      value={x.thinkingMode}
                      options={options.map((k) => [k, t(k)])}
                      onChange={(v) => update({ thinkingMode: v as Roster['thinkingMode'] })}
                    />
                  </div>
                  {!models.length && <p className="warning">{t('lobbyModels')}</p>}
                  {x.thinkingMode === 'budget' && (
                    <label>
                      {t('budget')}
                      <input
                        type="number"
                        min={1}
                        max={131072}
                        value={x.budget}
                        onChange={(e) => update({ budget: +e.target.value })}
                      />
                    </label>
                  )}
                  {x.thinkingMode === 'twoPass' && !s.helper && <p className="warning">{t('needHelper')}</p>}
                  <label>
                    {t('sceneNote')}
                    <input maxLength={1024} value={x.note} onChange={(e) => update({ note: e.target.value })} />
                  </label>
                </section>
              )
            })}
          </div>
        </div>
      </div>
    </Modal>
  )
}
export function Lobbies() {
  const { t, show, left, setLeft, error, s } = useStudio()
  const [code, open] = useState(''),
    [list, set] = useState<(Lobby & { seats: number })[]>([])
  useEffect(() => {
    if (!code) api('lobbies').then(set).catch(error)
  }, [code])
  const nav = !left && (
    <Icon title={t('navigation')} onClick={() => setLeft(true)}>
      <PanelLeft />
    </Icon>
  )
  if (code) return <Stage t={t} code={code} nav={nav} back={() => open('')} ctrl={s.ctrl} />
  return (
    <main className="page">
      <header>
        {nav}
        <h1>{t('lobbies')}</h1>
      </header>
      <div className="pageBody">
        <div className="groupShelf">
          <section className="section">
            <Mark className="brandMark" />
            <h2>{t('groupStory')}</h2>
            <p>{t('groupIntro')}</p>
            <button
              className="primary"
              data-action="forge-lobby"
              disabled={!s.characters.length}
              onClick={() => show(<Forge open={open} />)}
            >
              <Plus />
              {t('newLobby')}
            </button>
            {!s.characters.length && <p>{t('chooseCharacter')}</p>}
            <JoinCode t={t} />
          </section>
          {list.map((r) => (
            <button className="groupLink" key={r.id} onClick={() => open(r.code)}>
              <Users />
              <span>
                {r.title}
                <small>
                  {r.status === 'archived' ? t('archived') : r.code} · {r.seats} / {r.maxParticipants}
                </small>
              </span>
              <ArrowRight />
            </button>
          ))}
        </div>
      </div>
    </main>
  )
}
type Gate = { title: string; me: string; locked: boolean; full: boolean; status: Lobby['status'] }
export function Guest({ code }: { code?: string }) {
  const [lang, setLang] = useState<'en' | 'ru'>(navigator.language.startsWith('ru') ? 'ru' : 'en')
  const t: T = (k) => labels[lang][k]
  const [gate, setGate] = useState<Gate>(),
    [issue, setIssue] = useState<Key>(),
    [busy, setBusy] = useState(false)
  const [avatar, setAvatar] = useState(''),
    [profile, set] = useState({ name: '', title: '', pronouns: '', appearance: '' })
  const root = useRef<HTMLDivElement>(null)
  const path = 'lobbies/' + encodeURIComponent(code ?? '') + '/'
  function error(e: unknown) {
    setIssue(e instanceof Error && Object.hasOwn(labels.en, e.message) ? (e.message as Key) : 'providerError')
  }
  useEffect(() => {
    if (code)
      api(path + 'gate')
        .then(setGate)
        .catch(error)
  }, [code])
  useLayoutEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
  useLayoutEffect(() => {
    if (!gate?.me) return ritualEntrance(root.current)
  }, [gate?.me])
  async function enter() {
    setBusy(true)
    try {
      setGate({ ...gate!, ...(await api(path + 'join', { ...profile, avatar })) })
    } catch (e) {
      error(e)
    } finally {
      setBusy(false)
    }
  }
  const language = (
    <button className="ghost" onClick={() => setLang(lang === 'en' ? 'ru' : 'en')}>
      {lang === 'en' ? 'RU' : 'EN'}
    </button>
  )
  const unavailable =
    issue ??
    (gate?.status === 'archived' ? 'closedLobby' : gate?.locked ? 'lockedLobby' : gate?.full ? 'fullLobby' : undefined)
  return (
    <>
      <SanctumCanvas ambience="embers" intensity={65} phase="idle" />
      {gate?.me ? (
        <Stage code={code!} t={t} me={gate.me} nav={language} back={() => location.assign('/')} />
      ) : (
        <main className="gate">
          <div className="gatePanel" ref={root}>
            <div className="gateBrand">
              <Mark />
              Lorekeeper{language}
            </div>
            <RitualCrest />
            <small className="sideCaption">
              {t(code ? 'invitation' : 'lobbies')} {code && ' · ' + code}
            </small>
            <h1>{gate?.title || t('groupStory')}</h1>
            {!code ? (
              <>
                <JoinCode t={t} />
                <p>{t('ownerHint')}</p>
              </>
            ) : (
              <>
                {unavailable && (
                  <p className="warning" role="alert">
                    {t(unavailable)}
                  </p>
                )}
                {gate && !gate.full && !gate.locked && gate.status === 'active' ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      void enter()
                    }}
                  >
                    <Avatars value={avatar} set={setAvatar} t={t} />
                    {(['name', 'title', 'pronouns', 'appearance'] as const).map((field, i) => (
                      <label key={field}>
                        {t(field === 'title' ? 'epithet' : field)}
                        <input
                          maxLength={[64, 100, 48, 500][i]}
                          required={i === 0}
                          value={profile[field]}
                          onChange={(e) => set({ ...profile, [field]: e.target.value })}
                        />
                      </label>
                    ))}
                    <button className="primary ritualCta" disabled={!profile.name.trim() || busy}>
                      {t('enterLobby')}
                    </button>
                  </form>
                ) : unavailable ? (
                  <button onClick={() => location.reload()}>{t('retry')}</button>
                ) : (
                  <Sparkles />
                )}
              </>
            )}
          </div>
        </main>
      )}
    </>
  )
}
