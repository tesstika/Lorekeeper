import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Archive,
  ArchiveRestore,
  ArrowRight,
  PanelLeft,
  Plus,
  Users,
  Trash2,
  Sparkles,
  Globe,
  ImagePlus,
  ArrowLeft,
  MessagesSquare,
  BookOpen
} from 'lucide-react'
import { manageLobby, useDecision, type Listing } from './SceneTools'
import { disintegrate } from '../motion/choreography'
import { profileLimits } from '../domain/state'
import { Avatars } from './SeatPersona'
import { GuestSolo } from './GuestSolo'
import { api, flush, request } from '../api'
import { labels, type T, type Key } from '../i18n'
import type { Lobby, Seat, Room } from '../domain/groupPrompt'
import { providers, modes, overrideModel, type Provider } from '../domain/capabilities'
import { useStudio } from '../studio'
import { ritualEntrance } from '../motion/choreography'
import { Choice, Icon, Mark, Modal, Portrait, Range } from './Controls'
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
type Roster = { id?: string } & Required<
  Pick<Seat, 'characterId' | 'model' | 'provider' | 'thinkingMode' | 'budget' | 'note'>
>
function Forge({ open, room, focus }: { open?: (code: string) => void; room?: Room; focus?: string }) {
  const {
    s,
    snapshot: { catalog },
    c,
    t,
    show,
    error
  } = useStudio()
  const [title, setTitle] = useState(room?.title ?? ''),
    [scenario, setScenario] = useState(room?.scenario ?? '')
  const [cover, setCover] = useState(room?.cover ?? null),
    [upload, setUpload] = useState<File>()
  const [preview, setPreview] = useState(room?.cover ? '/api/lobbies/' + room.code + '/cover?v=' + room.cover : '')
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!upload) return
    const url = URL.createObjectURL(upload)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [upload])
  const humans = room?.members.filter((p) => p.kind === 'human').length ?? 1
  const [temperature, setTemperature] = useState(room?.temperature ?? 0.85)
  const [capacity, setCapacity] = useState(room?.maxParticipants ?? 4),
    [queue, setQueue] = useState(room?.turnMode === 'queue'),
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
  const [roster, setRoster] = useState<Roster[]>(() =>
    room
      ? room.members
          .filter((p) => p.kind === 'ai')
          .map((p) => ({
            id: p.id,
            characterId: p.characterId!,
            model: p.model!,
            provider: p.provider!,
            thinkingMode: p.thinkingMode!,
            budget: p.budget!,
            note: p.note || ''
          }))
      : s.characters.slice(0, 2).map((p) => slot(p.id))
  )
  const free = s.characters.filter((p) => !roster.some((x) => x.characterId === p.id))
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => ritualEntrance(root.current), [])
  useEffect(() => {
    if (focus) root.current?.querySelector<HTMLElement>('.targetSlot .slotFields button')?.focus()
  }, [focus])
  async function forge() {
    setBusy(true)
    try {
      await flush()
      const data = {
        title,
        scenario,
        maxParticipants: capacity,
        temperature,
        turnMode: queue ? 'queue' : 'manual',
        cover: upload ? (await api('lobbies/cover', upload)).cover : cover
      }
      if (room)
        await request(
          'lobbies/' + room.code,
          { ...data, aiMembers: roster.map(({ note, ...p }) => ({ ...p, directorNote: note })) },
          undefined,
          'PATCH'
        )
      else {
        const { code } = await api('lobbies', {
          ...data,
          ...(persona ? { personaId: persona } : { host: { name, avatar } }),
          roster
        })
        open!(code)
      }
      show(null)
    } catch (e) {
      setBusy(false)
      error(e)
    }
  }
  return (
    <Modal
      title={t(room ? 'editGroup' : 'forgeLobby')}
      className="groupForge"
      footer={
        <>
          {!room && persona && <small className="profileNotice">{t('shareProfile')}</small>}
          <button onClick={() => show(null)}>{t('cancel')}</button>
          <button
            className="primary ritualCta"
            disabled={
              busy ||
              !title.trim() ||
              (!room && !persona && !name.trim()) ||
              !roster.length ||
              roster.some((x) => !x.model || x.budget < 1 || x.budget > 131072)
            }
            onClick={forge}
          >
            {t(room ? 'save' : 'forgeAction')}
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
              <textarea rows={3} maxLength={12000} value={scenario} onChange={(e) => setScenario(e.target.value)} />
            </label>
            <div className="field">
              {t('seats')}
              <div className="groupTabs">
                {[3, 4, 5].map((n) => (
                  <button
                    key={n}
                    disabled={n < roster.length + humans}
                    aria-pressed={capacity === n}
                    onClick={() => setCapacity(n)}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
            <label htmlFor="lobby-cover">{t('coverImage')}</label>
            <div className="coverField">
              <input
                ref={file}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) setUpload(f)
                  e.target.value = ''
                }}
              />
              <button id="lobby-cover" onClick={() => file.current?.click()} title={t('addCover')}>
                {preview ? (
                  <img alt={t('coverImage')} src={preview} />
                ) : (
                  <>
                    <ImagePlus />
                    {t('addCover')}
                  </>
                )}
              </button>
              {preview && (
                <Icon
                  title={t('remove')}
                  onClick={() => {
                    setUpload(undefined)
                    setPreview('')
                    setCover(null)
                  }}
                >
                  <Trash2 />
                </Icon>
              )}
            </div>
            {!room && (
              <Choice
                label={t('hostPersona')}
                value={persona}
                options={[['', t('customName')], ...s.personas.map((p) => [p.id, p.name] as [string, string])]}
                onChange={setPersona}
              />
            )}
            {!room && !persona && (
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
            <Range
              label={t('temperature')}
              max={2}
              step={0.01}
              display={temperature.toFixed(2)}
              value={temperature}
              onChange={setTemperature}
            />
          </div>
          <div className="forgeRoster">
            <div className="caption">
              <Users />
              {t('groupCast')} · {roster.length + humans} / {capacity}
              <button
                className="link"
                disabled={!free.length || roster.length >= 4 || roster.length + humans >= capacity}
                onClick={() => setRoster([...roster, slot(free[0].id)])}
              >
                <Plus />
                {t('addAI')}
              </button>
            </div>
            {roster.map((x, i) => {
              const character = s.characters.find((p) => p.id === x.characterId) ?? {
                id: x.characterId,
                name: room?.members.find((p) => p.id === x.id)?.name ?? '',
                description: ''
              }
              const update = (patch: Partial<Roster>) =>
                setRoster(roster.map((a, j) => (j === i ? { ...a, ...patch } : a)))
              const models = catalog[x.provider].map((m) => overrideModel(m, s.overrides[x.provider + '/' + m.id]))
              const model = models.find((m) => m.id === x.model)
              const options: Roster['thinkingMode'][] = model?.supportsThinking ? modes(model) : ['auto', 'twoPass']
              return (
                <section className={'ritualCard groupSlot' + (focus && x.id === focus ? ' targetSlot' : '')} key={i}>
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
                      disabled={roster.length === 1 || (!!room?.live && room.live.memberId === x.id)}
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
  const { t, show, left, setLeft, error, s, initialLobby } = useStudio()
  const [code, open] = useState(initialLobby ?? ''),
    [list, set] = useState<Listing[]>([])
  const [filter, choose] = useState<'all' | 'active' | 'archived'>('all')
  const { ask, dialog } = useDecision(t)
  const visible = list.filter((r) => filter === 'all' || filter === r.status)
  function manage(r: Listing, action: 'archive' | 'restore' | 'delete', el: HTMLElement | null) {
    manageLobby(
      t,
      ask,
      r,
      action,
      async () => {
        if (action === 'delete') await disintegrate(el)
        set((current) =>
          action === 'delete'
            ? current.filter((x) => x.id !== r.id)
            : current.map((x) => (x.id === r.id ? { ...x, status: action === 'archive' ? 'archived' : 'active' } : x))
        )
      },
      error
    )
  }
  useEffect(() => {
    if (!code) api('lobbies').then(set).catch(error)
  }, [code])
  const nav = !left && (
    <Icon title={t('navigation')} onClick={() => setLeft(true)}>
      <PanelLeft />
    </Icon>
  )
  if (code)
    return (
      <Stage
        personas={s.personas}
        edit={(room, focus) => show(<Forge room={room} focus={focus} />)}
        t={t}
        code={code}
        nav={nav}
        back={() => open('')}
        ctrl={s.ctrl}
      />
    )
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
          {dialog}
          <div className="tabs">
            {(['all', 'active', 'archived'] as const).map((f) => (
              <button key={f} aria-pressed={filter === f} onClick={() => choose(f)}>
                {t(f)}
              </button>
            ))}
          </div>
          {!visible.length && <p>{t('empty')}</p>}
          {visible.map((r) => (
            <div className="lobbyCard" key={r.id}>
              <button className="groupLink" onClick={() => open(r.code)}>
                {r.cover ? (
                  <div className="cover">
                    <img src={'/api/lobbies/' + r.code + '/cover?v=' + r.cover} alt="" />
                  </div>
                ) : (
                  <MessagesSquare />
                )}
                <span>
                  {r.title}
                  <small>
                    {r.code} · {r.seats} / {r.maxParticipants}
                  </small>
                </span>
                <ArrowRight />
              </button>
              <div className="lobbyActions">
                {r.status === 'archived' && (
                  <small>
                    <Archive />
                    {t('archived')}
                  </small>
                )}
                <button
                  className="ghost"
                  data-action={r.status === 'active' ? 'archive' : 'restore'}
                  onClick={() => manage(r, r.status === 'active' ? 'archive' : 'restore', null)}
                >
                  {r.status === 'active' ? <Archive /> : <ArchiveRestore />}
                  {t(r.status === 'active' ? 'archiveLobby' : 'restoreLobby')}
                </button>
                <button
                  className="ghost"
                  data-action="delete"
                  onClick={(e) => manage(r, 'delete', e.currentTarget.closest('.lobbyCard'))}
                >
                  <Trash2 />
                  {t('deleteLobby')}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </main>
  )
}
type Gate = {
  host: boolean
  seats: number
  maxParticipants: number
  cover?: string
  banner?: string
  title: string
  me: string
  locked: boolean
  full: boolean
  status: Lobby['status']
}
export function Guest({ code, openStudio }: { code?: string; openStudio?: (code: string) => Promise<void> }) {
  const [lang, setLang] = useState<'en' | 'ru'>(navigator.language.startsWith('ru') ? 'ru' : 'en')
  const t: T = (k) => labels[lang][k]
  const [solo, play] = useState(false),
    [enabled, allow] = useState(false)
  const [gate, setGate] = useState<Gate>(),
    [issue, setIssue] = useState<Key>(),
    [busy, setBusy] = useState(false)
  const [avatar, setAvatar] = useState(''),
    [profile, set] = useState({
      name: '',
      title: '',
      pronouns: '',
      description: '',
      appearance: '',
      personality: '',
      speechStyle: '',
      backstory: '',
      notes: ''
    })
  const root = useRef<HTMLDivElement>(null)
  const path = 'lobbies/' + encodeURIComponent(code ?? '') + '/'
  function error(e: unknown) {
    setIssue(e instanceof Error && Object.hasOwn(labels.en, e.message) ? (e.message as Key) : 'providerError')
  }
  useEffect(() => {
    if (gate?.me || solo) return
    let alive = true,
      timer: number
    async function refresh() {
      try {
        if (!code) {
          const status = await api('guest/status')
          if (alive) allow(status.enabled)
        } else {
          const next: Gate = await api(path + 'gate?cover=' + (gate?.cover || ''))
          if (alive && next.host && openStudio) return await openStudio(code)
          if (alive) setGate((prev) => ({ ...next, banner: next.banner ?? (next.cover ? prev?.banner : undefined) }))
        }
      } catch (e) {
        if (alive) error(e)
      }
      if (alive) timer = window.setTimeout(refresh, 4000)
    }
    void refresh()
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [code, gate?.me, gate?.cover, solo])
  useLayoutEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
  useLayoutEffect(() => {
    if (!gate?.me && !solo) return ritualEntrance(root.current)
  }, [gate?.me, solo])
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
    <button className="gateLang" onClick={() => setLang(lang === 'en' ? 'ru' : 'en')}>
      <Globe />
      {lang === 'en' ? 'RU' : 'EN'}
    </button>
  )
  const unavailable =
    issue ??
    (gate?.status === 'archived' ? 'closedLobby' : gate?.locked ? 'lockedLobby' : gate?.full ? 'fullLobby' : undefined)
  return (
    <>
      <SanctumCanvas ambience="embers" intensity={65} phase="idle" />
      {solo ? (
        <GuestSolo t={t} language={language} back={() => play(false)} />
      ) : gate?.me ? (
        <Stage code={code!} t={t} me={gate.me} nav={language} back={() => location.assign('/')} />
      ) : (
        <main className="gate">
          <div className={'gatePanel' + (!code ? ' welcome' : '')} ref={root}>
            <div className="gateBrand">
              <Mark />
              Lorekeeper{language}
            </div>
            <RitualCrest />
            {gate?.banner && <img className="gateBanner" alt="" src={gate.banner} />}
            {code && (
              <small className="sideCaption">
                {t('invitation')} · {code}
                {gate &&
                  ' · ' +
                    (lang === 'ru'
                      ? 'Мест: ' + gate.seats + ' / ' + gate.maxParticipants
                      : gate.seats + ' / ' + gate.maxParticipants + ' seats')}
              </small>
            )}
            <h1>{gate?.title || t(code ? 'groupStory' : 'welcome')}</h1>
            {!code ? (
              <>
                <div className="welcomeChoices">
                  <section>
                    <MessagesSquare />
                    <h2>{t('joinGroup')}</h2>
                    <p>{t('groupIntro')}</p>
                    <JoinCode t={t} />
                  </section>
                  {enabled && (
                    <section>
                      <BookOpen />
                      <h2>{t('soloRP')}</h2>
                      <p>{t('soloIntro')}</p>
                      <button className="primary" data-action="solo" onClick={() => play(true)}>
                        {t('playSolo')}
                      </button>
                    </section>
                  )}
                </div>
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
                    <div className="joinIdentity">
                      {(['name', 'title', 'pronouns'] as const).map((field, i) => (
                        <label key={field}>
                          {t(field === 'title' ? 'epithet' : field)}
                          <input
                            name={field}
                            maxLength={profileLimits[field]}
                            required={i === 0}
                            value={profile[field]}
                            onChange={(e) => set({ ...profile, [field]: e.target.value })}
                          />
                        </label>
                      ))}
                    </div>
                    <div className="joinBasics">
                      {(['description', 'appearance'] as const).map((field) => (
                        <label key={field}>
                          {t(field)}
                          <textarea
                            name={field}
                            rows={2}
                            placeholder={t('optField')}
                            maxLength={profileLimits[field]}
                            value={profile[field]}
                            onChange={(e) => set({ ...profile, [field]: e.target.value })}
                          />
                        </label>
                      ))}
                    </div>
                    <details className="joinLore">
                      <summary>{t('deepLore')}</summary>
                      <div className="joinBasics">
                        {(['personality', 'speechStyle', 'backstory', 'notes'] as const).map((field) => (
                          <label key={field}>
                            {t(field)}
                            <textarea
                              name={field}
                              rows={3}
                              maxLength={profileLimits[field]}
                              value={profile[field]}
                              onChange={(e) => set({ ...profile, [field]: e.target.value })}
                            />
                          </label>
                        ))}
                      </div>
                    </details>
                    <small className="profileNotice">{t('shareProfile')}</small>
                    <button className="primary ritualCta" disabled={!profile.name.trim() || busy}>
                      {t('enterLobby')}
                    </button>
                  </form>
                ) : unavailable ? (
                  <button onClick={() => location.reload()}>{t('retry')}</button>
                ) : (
                  <Sparkles />
                )}
                <button className="link gateBack" onClick={() => location.assign('/')}>
                  <ArrowLeft />
                  {t('welcome')}
                </button>
              </>
            )}
          </div>
        </main>
      )}
    </>
  )
}
