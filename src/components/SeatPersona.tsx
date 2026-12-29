import { useLayoutEffect, useRef, useState } from 'react'
import { request } from '../api'
import { labels, type T, type Key } from '../i18n'
import type { Person } from '../domain/state'
import type { Seat } from '../domain/groupPrompt'
import { ritualEntrance } from '../motion/choreography'
import { Choice, Mark, Modal } from './Controls'
import { RitualCrest } from './Codex'

export function Avatars({
  t,
  value,
  set,
  custom,
  code
}: {
  custom?: string
  code?: string
  t: T
  value: string
  set: (v: string) => void
}) {
  return (
    <>
      <div className="avatarLabel">{t('chooseAvatar')}</div>
      <div className="groupAvatars" role="group" aria-label={t('chooseAvatar')}>
        {['', '/0.webp', '/1.webp', '/2.webp', ...(custom ? [custom] : [])].map((src, i) => (
          <button
            type="button"
            aria-label={t('chooseAvatar') + ' ' + (i + 1)}
            key={src}
            aria-pressed={src === value}
            onClick={() => set(src)}
          >
            {src ? (
              <img
                src={code && src === custom ? '/api/lobbies/' + code + '/portrait?file=' + src.slice(7) : src}
                alt=""
              />
            ) : (
              <Mark />
            )}
          </button>
        ))}
      </div>
    </>
  )
}

function fields(person: Person | Seat) {
  return {
    name: person.name,
    title: person.title ?? '',
    pronouns: person.pronouns ?? '',
    appearance: person.appearance ?? '',
    avatar: person.avatar ?? ''
  }
}

export function SeatPersona({
  seat,
  code,
  t,
  personas,
  close
}: {
  seat: Seat
  code: string
  t: T
  personas?: Person[]
  close: () => void
}) {
  const [initial] = useState(() => fields(seat))
  const [draft, set] = useState(initial)
  const [selected, select] = useState('')
  const [issue, report] = useState<Key>()
  const [busy, wait] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => ritualEntrance(root.current), [])
  const custom = [draft.avatar, seat.avatar].find((src) => src.startsWith('/media/'))
  async function save() {
    // Keep unrelated edits made by the other participant while this dialog was open.
    const changes = Object.fromEntries(
      Object.entries(draft).filter(([key, value]) => value !== initial[key as keyof typeof initial])
    )
    if (!Object.keys(changes).length) return close()
    wait(true)
    try {
      await request('lobbies/' + code + '/members/' + seat.id, changes, undefined, 'PATCH')
      close()
    } catch (e) {
      report(e instanceof Error && Object.hasOwn(labels.en, e.message) ? (e.message as Key) : 'providerError')
      wait(false)
    }
  }
  return (
    <Modal
      title={t('editPersona')}
      translate={t}
      dismiss={close}
      className="seatPersona"
      footer={
        <>
          <button className="ghost" onClick={close}>
            {t('cancel')}
          </button>
          <button className="primary" disabled={busy || !draft.name.trim()} onClick={save}>
            {t('save')}
          </button>
        </>
      }
    >
      <div className="ritual" ref={root}>
        <RitualCrest />
        <div>
          <Avatars
            t={t}
            custom={custom}
            code={personas ? undefined : code}
            value={draft.avatar}
            set={(avatar) => set({ ...draft, avatar })}
          />
        </div>
        {personas && personas.length > 0 && (
          <Choice
            translate={t}
            label={t('fillPersona')}
            options={personas.map((p) => [p.id, p.name, p.title])}
            value={selected}
            onChange={(id) => {
              select(id)
              set(fields(personas.find((p) => p.id === id)!))
            }}
          />
        )}
        <label>
          {t('name')}
          <input
            name="name"
            maxLength={64}
            required
            value={draft.name}
            onChange={(e) => set({ ...draft, name: e.target.value })}
          />
        </label>
        <div className="ritualFields">
          <label>
            {t('epithet')}
            <input
              name="title"
              maxLength={100}
              value={draft.title}
              onChange={(e) => set({ ...draft, title: e.target.value })}
            />
          </label>
          <label>
            {t('pronouns')}
            <input
              name="pronouns"
              maxLength={48}
              value={draft.pronouns}
              onChange={(e) => set({ ...draft, pronouns: e.target.value })}
            />
          </label>
        </div>
        <label>
          {t('appearance')}
          <textarea
            name="appearance"
            rows={3}
            maxLength={500}
            value={draft.appearance}
            onChange={(e) => set({ ...draft, appearance: e.target.value })}
          />
        </label>
        {issue ? (
          <p className="warning" role="alert">
            {t(issue)}
          </p>
        ) : (
          <small>{t('seatOnly')}</small>
        )}
      </div>
    </Modal>
  )
}
