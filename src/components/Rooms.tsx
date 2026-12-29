import { useState } from 'react'
import { DoorOpen, Edit3, Plus, Trash2, Users } from 'lucide-react'
import type { Room } from '../domain/groupPrompt'
import type { LobbyRoom } from '../domain/state'
import type { T } from '../i18n'
import { request } from '../api'
import { Choice, Icon, Modal } from './Controls'
import type { Ask } from './SceneTools'

export type RoomTools = {
  r: Room
  t: T
  host: boolean
  unread: Record<string, number>
  move: (id: string, memberId?: string) => void
  edit: (room: LobbyRoom | null) => void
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
              <Icon title={t('editRoom') + ' · ' + roomTitle(room, t)} onClick={() => edit(room)}>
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

export function RoomEditor({
  room,
  t,
  path,
  close,
  ask,
  report
}: {
  room: LobbyRoom | null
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
            {t(room ? 'save' : 'addRoom')}
          </button>
        </>
      }
    >
      <label>
        {t('roomName')}
        <input autoFocus value={name} maxLength={48} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        {t('atmosphere')}
        <textarea rows={4} value={description} maxLength={512} onChange={(e) => setDescription(e.target.value)} />
      </label>
    </Modal>
  )
}
