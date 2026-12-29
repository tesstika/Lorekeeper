import { MessageEditor, MessageSpeaker } from './MessageEditor'
import { RoomPromptPreview } from './RoomPromptPreview'
import { DiceButton, DiceStage, RollCards } from './Dice'
import { Rooms, RoomEditor, MoveSeat, type RoomTools } from './Rooms'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  Archive,
  Copy,
  Edit3,
  KeyRound,
  FileText,
  Lock,
  LogOut,
  PanelRightClose,
  SendHorizontal,
  Sparkles,
  Trash2,
  Unlock,
  UserMinus,
  Users
} from 'lucide-react'
import { copyLink, CopyLink, manageLobby, useDecision, usePictures, Pictures, type Ask } from './SceneTools'
import { api, request } from '../api'
import { labels, type T, type Key } from '../i18n'
import { SeatPersona } from './SeatPersona'
import type { Person } from '../domain/state'
import type { Room, GroupMessage } from '../domain/groupPrompt'
import { Icon, Mark } from './Controls'
import { Prose } from './Prose'
import { spotlight } from '../motion/choreography'

type Act = (body: object) => Promise<boolean>
function Face({ src, code }: { src: string; code: string }) {
  const url = src?.startsWith('/media/') ? '/api/lobbies/' + code + '/portrait?file=' + src.slice(7) : src
  return url ? <img className="avatar" alt="" src={url} /> : <Mark className="avatar" />
}
function Line({
  ask,
  m,
  t,
  code,
  live,
  owner,
  report,
  edit,
  act
}: {
  ask: Ask
  m: GroupMessage
  t: T
  code: string
  live: boolean
  owner: boolean
  report: (e: unknown) => void
  edit: boolean
  act: Act
}) {
  const [editing, setEditing] = useState(false)
  if (m.systemKind === 'scene_resumed')
    return (
      <div className="sceneResumed" title={new Date(m.createdAt).toLocaleString()}>
        <span>✦</span>
        {t('resumed')} · {t('entered').replace('{name}', m.senderName)}
        <span>✦</span>
      </div>
    )
  return (
    <article className={(m.senderKind === 'human' ? 'user' : 'assistant') + (live ? ' live' : '')}>
      <Face src={m.senderAvatar} code={code} />
      <div className="body">
        <div className="byline">
          <b>{m.senderName}</b>
          {m.model && (
            <small>
              {t('ai')} · {m.model.split('/').pop()}
            </small>
          )}
          {edit && !live && (!m.rolls?.length || (m.senderKind === 'ai' && (m.text || m.thought))) && (
            <div className="actions">
              <Icon data-action="edit-message" title={t('editTurn')} onClick={() => setEditing(true)}>
                <Edit3 />
              </Icon>
              <Icon
                title={t('deleteTurn')}
                onClick={() => {
                  ask({
                    title: 'deleteTurn',
                    cta: 'deleteTurn',
                    detail: 'messageWarning',
                    preview: (
                      <div>
                        <b>{m.senderName}</b>
                        <p>{m.text.slice(0, 160) || t('image')}</p>
                      </div>
                    ),
                    run: () => act({ type: 'delete', id: m.id })
                  })
                }}
              >
                <Trash2 />
              </Icon>
            </div>
          )}
        </div>
        <Pictures t={t} images={m.images?.map((file) => '/api/lobbies/' + code + '/media/' + file)} />
        {m.reasoningHidden && <span className="reasoningHint">{t('reasoningHidden')}</span>}
        {m.thought && (
          <details className="groupVeil">
            <summary>✧　{t('veil')}</summary>
            <p>{m.thought}</p>
          </details>
        )}
        {!live && <RollCards t={t} rolls={m.rolls} />}
        <Prose text={m.text || (live ? '…' : '')} />
        {editing && edit && (
          <MessageEditor
            t={t}
            initial={m.text}
            maxLength={16000}
            thought={owner && m.senderKind === 'ai' ? m.thought || undefined : undefined}
            speaker={
              <MessageSpeaker
                portrait={<Face src={m.senderAvatar} code={code} />}
                role={t(m.senderKind === 'ai' ? 'speaker' : 'participant')}
                name={m.senderName}
              />
            }
            close={() => setEditing(false)}
            save={async (text, _, thought) => {
              try {
                await request(
                  'lobbies/' + code + '/messages/' + m.id,
                  { text: thought !== undefined && text === m.text ? undefined : text, thought },
                  undefined,
                  'PATCH'
                )
                setEditing(false)
              } catch (e) {
                report(e)
              }
            }}
          />
        )}
      </div>
    </article>
  )
}
type EditLobby = (room: Room, id?: string) => void
function Cast({
  tools,
  mine,
  personas,
  ask,
  report,
  edit,
  room: r,
  preview,
  t,
  act,
  host,
  close,
  back
}: {
  tools: RoomTools
  mine: string
  personas?: Person[]
  ask: Ask
  report: (e: unknown) => void
  edit?: EditLobby
  room: Room
  preview?: () => void
  t: T
  act: Act
  host: boolean
  close: () => void
  back: () => void
}) {
  const [editing, select] = useState<string>()
  const person = r.members.find((p) => p.id === editing)
  const active = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => spotlight(active.current), [r.live?.id])
  const queue = r.turnMode === 'queue',
    open = r.status === 'active'
  return (
    <aside className="inspector groupCast">
      <header>
        <Users />
        <h2>{t('groupCast')}</h2>
        <small>
          {r.members.length} / {r.maxParticipants}
        </small>
        <Icon title={t('close')} onClick={close}>
          <PanelRightClose />
        </Icon>
      </header>
      {open && person && (
        <SeatPersona
          key={person.id}
          code={r.code}
          t={t}
          seat={person}
          personas={host ? personas : undefined}
          close={() => select(undefined)}
        />
      )}
      <div className="inspectorBody">
        <Rooms tools={tools} />
        <section>
          {r.members.map((p) => {
            const ai = p.kind === 'ai',
              online = r.online.includes(p.id),
              live = r.live?.memberId === p.id

            return (
              <div
                key={p.id}
                data-seat={p.name}
                className={'groupSeat' + (live ? ' speaking' : '')}
                ref={live ? active : null}
              >
                <div className="seatFace">
                  <Face src={p.avatar} code={r.code} />
                  {!ai && <i className={online ? 'online' : ''} title={t(online ? 'online' : 'offline')} />}
                </div>
                <div className="seatText">
                  <b>{p.name}</b>
                  <MoveSeat tools={tools} roomId={p.roomId!} id={p.id} ai={ai} name={p.name} />
                  {ai ? (
                    <>
                      <small>{p.model?.split('/').pop()}</small>
                      <small>
                        {p.provider} · {t(p.thinkingMode!)}
                      </small>
                    </>
                  ) : (
                    <small className={r.typing.includes(p.id) ? 'shimmer' : ''}>
                      {r.typing.includes(p.id) ? (
                        t('typingNow')
                      ) : (
                        <>
                          <span>{[t(p.role), p.pronouns].filter(Boolean).join(' · ')}</span>
                          {p.title && <span>{p.title}</span>}
                        </>
                      )}
                    </small>
                  )}
                </div>
                {open && !ai && (host || p.id === mine) && (
                  <Icon
                    className="icon seatEdit"
                    data-action="edit-persona"
                    title={t('editPersona') + ' · ' + p.name}
                    onClick={() => select(p.id)}
                  >
                    <Edit3 />
                  </Icon>
                )}
                {host && open && ai && edit && (
                  <Icon className="icon seatEdit" title={t('edit') + ' · ' + p.name} onClick={() => edit(r, p.id)}>
                    <Edit3 />
                  </Icon>
                )}
                {host && open && ai && p.roomId === r.roomId && (
                  <button
                    className="cue"
                    disabled={!live && !queue && !!r.live}
                    onClick={() => act(live ? { type: 'stop' } : { type: 'speak', id: p.id })}
                  >
                    {t(live ? 'stop' : queue && r.live ? 'enqueue' : 'speak')}
                  </button>
                )}
                {host && open && p.role === 'guest' && (
                  <Icon
                    title={t('kick')}
                    onClick={() => {
                      ask({
                        title: 'kick',
                        cta: 'kick',
                        detail: 'kickWarning',
                        preview: (
                          <>
                            <Face src={p.avatar} code={r.code} />
                            <b>{p.name}</b>
                          </>
                        ),
                        run: () => act({ type: 'kick', id: p.id })
                      })
                    }}
                  >
                    <UserMinus />
                  </Icon>
                )}
              </div>
            )
          })}
          {Array.from({ length: r.maxParticipants - r.members.length }, (_, i) => (
            <div className="openSeat" key={i}>
              {t('freeSeat')}
            </div>
          ))}
        </section>
        <section>
          <div className="caption">
            <Sparkles />
            {t('director')}
          </div>
          {host && open ? (
            <div className="groupTabs">
              {(['manual', 'queue'] as const).map((mode) => (
                <button
                  key={mode}
                  aria-pressed={r.turnMode === mode}
                  onClick={() => act({ type: 'director', turnMode: mode, autoReply: false })}
                >
                  {t(mode)}
                </button>
              ))}
            </div>
          ) : (
            <p>{t(r.turnMode)}</p>
          )}
          {preview && (
            <button className="link roomPromptButton" data-action="preview" onClick={preview}>
              <FileText />
              {t('roomPrompt')}
            </button>
          )}
          {queue && (
            <>
              <button
                className="twoPass"
                disabled={!host || !open}
                aria-pressed={r.autoReply}
                onClick={() => act({ type: 'director', turnMode: 'queue', autoReply: !r.autoReply })}
              >
                <i />
                {t('autoCue')}
              </button>
              <div className="queueList">
                {r.queue.map((id) => r.members.find((p) => p.id === id)?.name).join(' → ')}
              </div>
            </>
          )}
        </section>
        {!open && (
          <section className="archivedBanner">
            <Archive />
            {t('closedLobby')}
          </section>
        )}
        {(host || open) && (
          <section className="groupControls">
            {host ? (
              <>
                {open ? (
                  <>
                    {edit && (
                      <button data-action="edit-lobby" onClick={() => edit(r)}>
                        <Edit3 />
                        {t('editLobby')}
                      </button>
                    )}
                    <button onClick={() => act({ type: 'lock', locked: !r.locked })}>
                      {r.locked ? <Unlock /> : <Lock />}
                      {t(r.locked ? 'unlockLobby' : 'lockLobby')}
                    </button>
                    <button
                      onClick={() =>
                        ask({
                          title: 'newCode',
                          cta: 'newCode',
                          detail: 'rotateWarning',
                          preview: (
                            <b>
                              {r.title} · {r.code}
                            </b>
                          ),
                          run: () => act({ type: 'rotate' })
                        })
                      }
                    >
                      <KeyRound />
                      {t('newCode')}
                    </button>
                    <button data-action="archive" onClick={() => manageLobby(t, ask, r, 'archive', () => {}, report)}>
                      <Archive />
                      {t('archiveLobby')}
                    </button>
                  </>
                ) : (
                  <button
                    data-action="restore"
                    className="primary"
                    onClick={() => manageLobby(t, ask, r, 'restore', () => {}, report)}
                  >
                    <Archive />
                    {t('restoreLobby')}
                  </button>
                )}
                <button data-action="delete" onClick={() => manageLobby(t, ask, r, 'delete', back, report)}>
                  <Trash2 />
                  {t('deleteLobby')}
                </button>
              </>
            ) : (
              <button
                onClick={async () => {
                  if (await act({ type: 'leave' })) back()
                }}
              >
                {t('leaveLobby')}
              </button>
            )}
          </section>
        )}
      </div>
    </aside>
  )
}
type Props = {
  personas?: Person[]
  edit?: EditLobby
  t: T
  code: string
  nav: ReactNode
  back: () => void
  me?: string
  ctrl?: boolean
}
export function Stage({ personas, edit, code: initial, me, t, nav, back, ctrl }: Props) {
  const [code, setCode] = useState(initial),
    [room, set] = useState<Room>(),
    [right, toggle] = useState(innerWidth >= 1200)
  const [notice, show] = useState<Key>(),
    [connected, online] = useState(false),
    [removed, remove] = useState(false)
  const [text, write] = useState(''),
    [sending, wait] = useState(false)
  const scroll = useRef<HTMLDivElement>(null),
    pinned = useRef(true),
    last = useRef(0)
  const path = 'lobbies/' + code + '/'
  const { ask, dialog } = useDecision(t)
  const [previewing, preview] = useState(false)
  const [editorId, editRoom] = useState<string | null>()
  const seen = useRef(new Map<string, number>())
  const [copyUrl, setCopy] = useState('')
  const pictures = usePictures(t, 'lobbies/' + code, show, sending)
  useEffect(() => {
    if (location.hostname.endsWith('.trycloudflare.com')) {
      let endpoint = path + 'snapshot'
      let alive = true,
        timer: number
      async function refresh() {
        try {
          const r: Room = await api(endpoint)
          if (!alive) return
          endpoint = 'lobbies/' + r.id + '/snapshot'
          set(r)
          online(true)
          if (r.code !== code) {
            if (me) history.replaceState(null, '', '/lobby/' + r.code)
            setCode(r.code)
            return
          }
        } catch (e) {
          if (!alive) return
          online(false)
          if (e instanceof Error && ['invalid', 'missingLobby'].includes(e.message)) {
            remove(true)
            return
          }
        }
        timer = window.setTimeout(refresh, 1200)
      }
      void refresh()
      return () => {
        alive = false
        clearTimeout(timer)
      }
    }
    const stream = new EventSource('/api/' + path + 'events')
    const listen = (event: string, f: (data: any) => void) =>
      stream.addEventListener(event, (e) => f(JSON.parse((e as MessageEvent).data)))
    for (const event of ['snapshot', 'join', 'leave', 'change', 'message', 'done', 'lobby_updated'])
      listen(event, (r: Room) => {
        set(r)
        online(true)
        if (r.code !== code) {
          if (me) history.replaceState(null, '', '/lobby/' + r.code)
          setCode(r.code)
        }
      })
    for (const event of ['typing', 'presence', 'start']) listen(event, (data) => set((r) => r && { ...r, ...data }))
    listen('rooms', (rooms) => set((r) => r && { ...r, rooms }))
    listen('queue', (queue) => set((r) => r && { ...r, queue }))
    for (const event of ['delta', 'thought'])
      listen(event, (chunk) =>
        set((r) => {
          const key = event === 'delta' ? 'text' : 'thought'
          return r?.live ? { ...r, live: { ...r.live, [key]: r.live[key] + chunk } } : r
        })
      )
    listen('issue', show)
    listen('lobby_deleted', () => {
      stream.close()
      back()
    })
    listen('removed', () => {
      stream.close()
      remove(true)
    })
    stream.onerror = () => {
      online(false)
      if (stream.readyState === EventSource.CLOSED) remove(true)
    }
    return () => stream.close()
  }, [code])
  useEffect(() => {
    const wide = matchMedia('(min-width:1200px)')
    const resize = () => toggle(wide.matches)
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape' && !document.querySelector('[role=dialog],[data-choice-portal]') && !wide.matches)
        toggle(false)
    }
    wide.addEventListener('change', resize)
    document.addEventListener('keydown', escape)
    return () => {
      wide.removeEventListener('change', resize)
      document.removeEventListener('keydown', escape)
    }
  }, [])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => show(undefined), 4200)
    return () => clearTimeout(timer)
  }, [notice])
  useLayoutEffect(() => {
    pinned.current = true
    last.current = 0
    write('')
    pictures.clear()
  }, [room?.roomId])
  useLayoutEffect(() => {
    for (const r of room?.rooms ?? [])
      if (r.id === room?.roomId || !seen.current.has(r.id)) seen.current.set(r.id, r.messageCount)
  }, [room?.rooms])
  useLayoutEffect(() => {
    const el = scroll.current
    if (el && pinned.current) el.scrollTop = el.scrollHeight
  }, [room?.roomId, room?.messages.length, room?.live?.text, room?.live?.thought])
  const act: Act = async (body) => {
    try {
      await api(path + 'action', { ...body, roomId: room?.roomId })
      return true
    } catch (e) {
      show(e instanceof Error && Object.hasOwn(labels.en, e.message) ? (e.message as Key) : 'providerError')
      return false
    }
  }
  async function submit() {
    if ((!text.trim() && !pictures.images.length) || pictures.busy || sending || !connected) return
    wait(true)
    if (await act({ type: 'message', text, images: pictures.images })) {
      pictures.clear()
      write('')
      last.current = 0
      pinned.current = true
    }
    wait(false)
  }
  async function copy() {
    const link = location.origin + '/lobby/' + code
    if (await copyLink(link)) show('copied')
    else setCopy(link)
  }
  if (!room || removed)
    return (
      <main className="gate">
        <button onClick={back}>
          <ArrowLeft />
          {t(removed ? 'accessEnded' : 'lostConnection')}
        </button>
      </main>
    )
  const mine = me || room.hostMemberId,
    host = mine === room.hostMemberId,
    open = room.status === 'active'
  function report(e: unknown) {
    show(e instanceof Error && Object.hasOwn(labels.en, e.message) ? (e.message as Key) : 'providerError')
  }
  const tools = {
    r: room,
    t,
    host,
    edit: editRoom,
    unread: Object.fromEntries(
      room.rooms.map((r) => [r.id, Math.max(0, r.messageCount - (seen.current.get(r.id) ?? r.messageCount))])
    ),
    move: (id: string, memberId = 'self') => {
      void api(path + 'rooms/' + id + '/move', { memberId }).catch(report)
    }
  }
  const actors = room.members.filter((p) => p.kind === 'ai' && p.roomId === room.roomId)
  const openPreview = host && actors.length ? () => preview(true) : undefined
  const editor = editorId === null ? null : room.rooms.find((r) => r.id === editorId)
  const current = room.rooms.find((r) => r.id === room.roomId)!
  const typing = room.members.filter((p) => p.id !== mine && room.typing.includes(p.id)).map((p) => p.name)
  return (
    <div className={'roomWrap ' + (right ? 'right' : '')}>
      {dialog}
      {previewing && openPreview && (
        <RoomPromptPreview
          key={room.roomId}
          room={room}
          actors={actors}
          path={path}
          t={t}
          close={() => preview(false)}
        />
      )}
      {editor !== undefined && (
        <RoomEditor
          t={t}
          room={editor}
          occupants={room.members.filter((p) => p.roomId === editorId).length}
          close={() => editRoom(undefined)}
          ask={ask}
          path={path}
          report={report}
        />
      )}
      {copyUrl && <CopyLink t={t} title="inviteCopy" url={copyUrl} close={() => setCopy('')} />}
      <main className="reading groupReading">
        <DiceStage scene={room.roomId} rolls={room.messages.flatMap((m) => m.rolls ?? [])} t={t}>
          <header>
            {nav}
            {(!me || host) && (
              <Icon title={t('lobbies')} onClick={back}>
                <ArrowLeft />
              </Icon>
            )}
            {room.cover && (
              <img className="stageCover" alt="" src={'/api/lobbies/' + code + '/cover?v=' + room.cover} />
            )}
            <div className="headline">
              <h2>{room.title}</h2>
              <div className="metadata">
                <span>{t('groupStory')}</span>
                <small>
                  {room.members.length} / {room.maxParticipants}
                </small>
              </div>
            </div>
            {!host && (
              <button
                className="exitRoom"
                title={t('leaveLobby')}
                onClick={async () => {
                  if (open) await act({ type: 'leave' })
                  back()
                }}
              >
                <LogOut />
                <span>{t('leaveLobby')}</span>
              </button>
            )}
            {openPreview && (
              <Icon data-action="preview" title={t('roomPrompt')} onClick={openPreview}>
                <FileText />
              </Icon>
            )}
            <button className="inviteChip" onClick={copy} title={t('inviteCopy')}>
              <Copy />
              {code}
            </button>
            {!right && (
              <Icon title={t('groupCast')} onClick={() => toggle(true)}>
                <Users />
              </Icon>
            )}
          </header>
          <Rooms strip tools={tools} />
          <div
            className="scroll"
            ref={scroll}
            onScroll={(e) => {
              const el = e.currentTarget
              pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 70
            }}
          >
            <div className="timeline">
              <div className="chapter">
                <span>✦</span>
                {t(room.scenario ? 'premise' : 'groupStory')}
                <span>✦</span>
              </div>
              {!room.messages.length && !room.live && host && room.members.length < room.maxParticipants && open && (
                <p className="groupHint">{t('inviteHint')}</p>
              )}
              {room.scenario && (
                <div className="groupPremise">
                  <Prose text={room.scenario} />
                </div>
              )}
              {current.description && <p className="roomAtmosphere">{current.description}</p>}
              {[...room.messages, ...(room.live ? [room.live] : [])].map((m) => (
                <Line
                  ask={ask}
                  key={m.id}
                  t={t}
                  code={code}
                  m={m}
                  act={act}
                  live={room.live === m}
                  report={report}
                  owner={host}
                  edit={open && (host || m.memberId === mine)}
                />
              ))}
            </div>
          </div>
          <div className="ground">
            {!open ? (
              <small>{t('closedLobby')}</small>
            ) : (
              <div className="composer">
                {pictures.preview}
                <textarea
                  onPaste={pictures.paste}
                  rows={2}
                  placeholder={t('write')}
                  maxLength={16000}
                  value={text}
                  readOnly={sending}
                  onChange={(e) => {
                    const v = e.target.value
                    write(v)
                    if (!v || Date.now() - last.current > 1200) {
                      last.current = v ? Date.now() : 0
                      void act({ type: 'typing', active: !!v })
                    }
                  }}
                  onKeyDown={(e) => {
                    if (
                      e.key === 'Enter' &&
                      !e.nativeEvent.isComposing &&
                      !e.shiftKey &&
                      (!ctrl || e.ctrlKey || e.metaKey)
                    ) {
                      e.preventDefault()
                      void submit()
                    }
                  }}
                />
                <div className="tools">
                  {pictures.attach}
                  <DiceButton
                    roomId={room.roomId}
                    key={room.roomId}
                    path={path + 'roll'}
                    t={t}
                    disabled={!connected || sending}
                    report={report}
                  />
                  <small className={typing.length ? 'shimmer' : ''}>
                    {!connected
                      ? t('lostConnection')
                      : typing.length
                        ? typing.join(', ') + ' ' + t('typingNow')
                        : room.members.find((p) => p.id === mine)?.name}
                  </small>
                  <button
                    className="primary"
                    disabled={(!text.trim() && !pictures.images.length) || pictures.busy || sending || !connected}
                    onClick={submit}
                  >
                    {t('send')}
                    <SendHorizontal />
                  </button>
                </div>
              </div>
            )}
          </div>
        </DiceStage>
      </main>
      <div className="side end" inert={!right}>
        <Cast
          tools={tools}
          mine={mine}
          personas={personas}
          ask={ask}
          report={() => show('providerError')}
          edit={edit}
          t={t}
          room={room}
          host={host}
          preview={openPreview}
          close={() => toggle(false)}
          back={back}
          act={act}
        />
      </div>
      {right && <div className="shade" onClick={() => toggle(false)} />}
      {notice && (
        <div role="status" className="toast">
          {t(notice)}
        </div>
      )}
    </div>
  )
}
