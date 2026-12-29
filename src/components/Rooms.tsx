import { useState } from 'react'
import { BookOpen, CookingPot, DoorOpen, Edit3, Feather, MessageSquare, Plus, Trash2, Trees, Users } from 'lucide-react'
import type { Room } from '../domain/groupPrompt'
import type { LobbyRoom } from '../domain/state'
import type { T } from '../i18n'
import { request } from '../api'
import { Choice, Icon, Modal } from './Controls'
import { RitualCrest } from './Codex'
import type { Ask } from './SceneTools'

export type RoomTools = {
  r: Room
  t: T
  host: boolean
  unread: Record<string, number>
  move: (id: string, memberId?: string) => void
  edit: (roomId: string | null) => void
}
export function roomTitle(room: LobbyRoom, t: T) {
  return room.isDefault && room.name === 'Main hall' ? t('mainHall') : room.name
}
export function Rooms({ tools, strip = false }: { tools: RoomTools; strip?: boolean }) {
  const { r, t, host, unread, move, edit } = tools
  const open = r.status === 'active'
  return (
    <section className={strip ? 'roomStrip' : 'roomList'} aria-label={t('rooms')}>
      {!strip && (
        <div className="caption">
          <DoorOpen />
          {t('rooms')}
        </div>
      )}
      {r.rooms.map((room) => {
        const count = r.members.filter((p) => p.roomId === room.id).length
        const current = r.roomId === room.id
        return (
          <div key={room.id} className="roomRow">
            <button
              className="roomTab"
              aria-pressed={current}
              disabled={!open && !current}
              title={room.description || roomTitle(room, t)}
              onClick={() => !current && move(room.id)}
            >
              <span>{roomTitle(room, t)}</span>
              <small>
                <Users />
                {count}
              </small>
              {!!unread[room.id] && !current && <b className="unread">{unread[room.id]}</b>}
            </button>
            {!strip && open && host && (
              <Icon title={t('editRoom') + ' · ' + roomTitle(room, t)} onClick={() => edit(room.id)}>
                <Edit3 />
              </Icon>
            )}
          </div>
        )
      })}
      {open && r.rooms.length < 12 && (
        <button className="addRoom" title={t('addRoom')} onClick={() => edit(null)}>
          <Plus />
          {t('addRoom')}
        </button>
      )}
    </section>
  )
}

export function MoveSeat({
  tools,
  id,
  roomId,
  ai,
  name
}: {
  tools: RoomTools
  id: string
  roomId: string
  ai: boolean
  name: string
}) {
  const { r, t, host, move } = tools
  const room = r.rooms.find((x) => x.id === roomId)!
  if (r.rooms.length < 2) return null
  return host && id !== r.hostMemberId && r.status === 'active' ? (
    <Choice
      compact
      translate={t}
      label={t(ai ? 'moveAI' : 'moveSeat') + ' · ' + name}
      value={roomId}
      options={r.rooms.map((x) => [x.id, roomTitle(x, t)])}
      onChange={(rid) => move(rid, id)}
    />
  ) : (
    <small className="location">{roomTitle(room, t)}</small>
  )
}

const suggestions = [
  ['kitchen', CookingPot],
  ['library', BookOpen],
  ['courtyard', Trees],
  ['study', Feather]
] as const

export function RoomEditor({
  room,
  occupants,
  t,
  path,
  close,
  ask,
  report
}: {
  room: LobbyRoom | null
  occupants: number
  t: T
  path: string
  close: () => void
  ask: Ask
  report: (e: unknown) => void
}) {
  const [name, setName] = useState(room ? roomTitle(room, t) : ''),
    [description, setDescription] = useState(room?.description ?? '')
  const [busy, wait] = useState(false)
  async function save(remove = false) {
    wait(true)
    try {
      await request(
        path + 'rooms' + (room ? '/' + room.id : ''),
        remove ? undefined : { name: room && name === roomTitle(room, t) ? room.name : name, description },
        undefined,
        remove ? 'DELETE' : room ? 'PATCH' : 'POST'
      )
      close()
    } catch (e) {
      report(e)
    } finally {
      wait(false)
    }
  }
  return (
    <Modal
      translate={t}
      dismiss={close}
      className="roomEditor"
      title={t(room ? 'editRoom' : 'addRoom')}
      footer={
        <>
          {room && !room.isDefault && (
            <Icon
              title={t('removeRoom')}
              onClick={() => {
                close()
                ask({
                  title: 'removeRoom',
                  cta: 'removeRoom',
                  detail: 'roomWarning',
                  preview: <b>{room.name}</b>,
                  run: () => save(true)
                })
              }}
            >
              <Trash2 />
            </Icon>
          )}
          <button className="ghost" onClick={close}>
            {t('cancel')}
          </button>
          <button className="primary" disabled={!name.trim() || busy} onClick={() => save()}>
            {room ? t('save') : t('createRoom') + ' ✦'}
          </button>
        </>
      }
    >
      <RitualCrest />
      {room && (
        <div className="roomSummary">
          <DoorOpen />
          <div>
            <strong>{roomTitle(room, t)}</strong>
            <div className="roomStats">
              <span>
                <Users />
                {t('occupants')} <b>{occupants}</b>
              </span>
              <span>
                <MessageSquare />
                {t('messageCount')} <b>{room.messageCount}</b>
              </span>
              <span className={room.dormant ? '' : 'awake'}>{t(room.dormant ? 'dormant' : 'activeChat')}</span>
            </div>
          </div>
        </div>
      )}
      <label>
        {t('roomName')}
        <input
          autoFocus
          placeholder={t('roomNameHint')}
          value={name}
          maxLength={48}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      {!room && (
        <div className="roomSuggestions">
          {suggestions.map(([key, Symbol]) => (
            <button type="button" key={key} aria-pressed={name === t(key)} onClick={() => setName(t(key))}>
              <Symbol />
              {t(key)}
            </button>
          ))}
        </div>
      )}
      <label>
        {t('atmosphere')}
        <textarea
          placeholder={t('atmosphereHint')}
          rows={4}
          value={description}
          maxLength={512}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
    </Modal>
  )
}
