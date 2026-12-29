import { useEffect, useState } from 'react'
import { BookOpen, DoorOpen, ScrollText } from 'lucide-react'
import { request } from '../api'
import type { groupPrompt, Room, Seat } from '../domain/groupPrompt'
import type { T } from '../i18n'
import { Modal, Choice } from './Controls'
import { roomTitle } from './Rooms'

type Preview = Pick<
  ReturnType<typeof groupPrompt>,
  'messages' | 'system' | 'history' | 'reserve' | 'available' | 'window' | 'dropped' | 'overflow'
>

export function RoomPromptPreview({
  room,
  actors,
  path,
  t,
  close
}: {
  room: Room
  actors: Seat[]
  path: string
  t: T
  close: () => void
}) {
  const [selected, select] = useState<string>()
  const actor = actors.find((a) => a.id === selected) ?? actors.find((a) => a.roomId === room.roomId) ?? actors[0]
  const active = room.rooms.find((r) => r.id === room.roomId)!
  const stationed = room.rooms.find((r) => r.id === actor.roomId)
  const [result, set] = useState<{ aiId: string; plan?: Preview }>()
  const url = path + 'prompt-preview?' + new URLSearchParams({ roomId: active.id, aiId: actor.id })
  useEffect(() => {
    const ac = new AbortController()
    request(url, undefined, ac.signal)
      .then((r) => r.json())
      .then((plan) => {
        if (!ac.signal.aborted) set({ aiId: actor.id, plan })
      })
      .catch(() => {
        if (!ac.signal.aborted) set({ aiId: actor.id })
      })
    return () => ac.abort()
  }, [url, actor.id, room.messages, room.members, room.rooms, room.scenario])
  const plan = result?.aiId === actor.id ? result.plan : undefined
  const fmt = (n: number) => n.toLocaleString(document.documentElement.lang)
  return (
    <Modal title={t('what')} className="roomPrompt" translate={t} dismiss={close}>
      <div className="promptTarget">
        <span>
          <DoorOpen />
          {roomTitle(active, t)}
        </span>
        {stationed && stationed.id !== active.id && (
          <small className="actorLocation">{t('currentlyIn').replace('{room}', () => roomTitle(stationed, t))}</small>
        )}
        <small className="promptModel">{actor.model}</small>
        {actors.length > 1 ? (
          <Choice
            translate={t}
            label={t('speaker')}
            compact
            options={actors.map((p) => [p.id, p.name])}
            value={actor.id}
            onChange={select}
          />
        ) : (
          <b>{actor.name}</b>
        )}
      </div>
      {!plan ? (
        <p role="status">{t(result?.aiId === actor.id ? 'providerError' : 'loading')}</p>
      ) : (
        <>
          <div className="promptBudget">
            <div>
              {t('systemCast')}
              <output>{fmt(plan.system)}</output>
            </div>
            <div>
              {t('roomHistory')}
              <output>{fmt(plan.history)}</output>
            </div>
            <div>
              {t('reserve')}
              <output>{fmt(plan.reserve)}</output>
            </div>
            <div>
              {t('available')} / {t('context')}
              <output>
                {fmt(plan.available)} / {fmt(plan.window)}
              </output>
            </div>
          </div>
          {plan.overflow && <p className="warning">{t('overflow')}</p>}
          <div className="promptColumns" key={actor.id}>
            <section>
              <div className="caption">
                <ScrollText />
                {t('systemCast')}
              </div>
              <div className="promptText" tabIndex={0}>
                {plan.messages.map((m, i) => m.role === 'system' && <pre key={i}>{m.content}</pre>)}
              </div>
            </section>
            <section>
              <div className="caption">
                <BookOpen />
                {t('roomHistory')}
              </div>
              <div className="promptText" tabIndex={0}>
                {plan.messages.map(
                  (m, i) =>
                    m.role !== 'system' && (
                      <div className="promptTurn" key={i}>
                        <small>{m.role}</small>
                        <pre>{m.content}</pre>
                        {m.images?.map((file) => (
                          <img key={file} className="avatar" alt={t('image')} src={'/api/' + path + 'media/' + file} />
                        ))}
                      </div>
                    )
                )}
              </div>
            </section>
          </div>
          <small className="promptMeta">
            ≈ {fmt(plan.system + plan.history)} {t('tokens')} · {t('dropped')} {plan.dropped}
          </small>
        </>
      )}
    </Modal>
  )
}
