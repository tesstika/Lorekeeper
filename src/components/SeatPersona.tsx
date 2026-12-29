import { useState } from 'react'
import { request } from '../api'
import { labels, type T, type Key } from '../i18n'
import { profileLimits, type Person } from '../domain/state'
import type { Seat } from '../domain/groupPrompt'
import { estimate, personaBlock } from '../domain/context'
import { Choice, Mark, Modal, Portrait } from './Controls'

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
    avatar: person.avatar ?? '',
    description: person.description ?? '',
    appearance: person.appearance ?? '',
    personality: person.personality ?? '',
    speechStyle: person.speechStyle ?? '',
    backstory: person.backstory ?? '',
    notes: person.notes ?? ''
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
  return (
    <RichPersona
      person={{ ...initial, id: seat.id }}
      title={t('editPersona')}
      code={code}
      t={t}
      personas={personas}
      close={close}
      save={async ({ id, ...draft }) => {
        // Send only edits so the host and guest can change different fields concurrently.
        const changes = Object.fromEntries(
          Object.entries(draft).filter(([key, value]) => value !== initial[key as keyof typeof initial])
        )
        if (Object.keys(changes).length)
          await request('lobbies/' + code + '/members/' + id, changes, undefined, 'PATCH')
      }}
    />
  )
}

export function RichPersona({
  person,
  code,
  t,
  title,
  personas,
  close,
  save
}: {
  person: Person
  code?: string
  title: string
  t: T
  personas?: Person[]
  close: () => void
  save: (value: Person) => Promise<void> | void
}) {
  const [draft, set] = useState(() => fields(person))
  const [selected, select] = useState('')
  const [issue, report] = useState<Key>()
  const [busy, wait] = useState(false)
  const custom = [draft.avatar, person.avatar].find((src) => src?.startsWith('/media/'))
  const preview = { ...draft, id: person.id }
  if (!personas && code && draft.avatar.startsWith('/media/'))
    preview.avatar = '/api/lobbies/' + code + '/portrait?file=' + draft.avatar.slice(7)
  const excerpt = personaBlock(preview)
  async function submit() {
    wait(true)
    try {
      await save({ ...draft, id: person.id, name: draft.name.trim() })
      close()
    } catch (e) {
      report(e instanceof Error && Object.hasOwn(labels.en, e.message) ? (e.message as Key) : 'providerError')
      wait(false)
    }
  }
  function area(key: 'description' | 'appearance' | 'personality' | 'speechStyle' | 'backstory' | 'notes') {
    return (
      <label>
        {t(key)}
        <textarea
          name={key}
          maxLength={profileLimits[key]}
          rows={3}
          value={draft[key]}
          onChange={(e) => set({ ...draft, [key]: e.target.value })}
        />
      </label>
    )
  }
  return (
    <Modal
      title={title}
      translate={t}
      dismiss={close}
      className="studioModal personaStudio seatPersona"
      footer={
        <>
          <span className="tokenBadge">
            {t('personaTokens')} · <strong>{estimate(excerpt).toLocaleString()}</strong>
          </span>
          <button className="ghost" onClick={close}>
            {t('cancel')}
          </button>
          <button className="primary" disabled={busy || !draft.name.trim()} onClick={submit}>
            {t('save')}
          </button>
        </>
      }
    >
      <div className="studioGrid">
        <div className="studioSide">
          <span className="sideCaption">{t('personaPreview')}</span>
          <div className="personaPreview">
            <Portrait person={preview} />
            <div>
              <h3>{draft.name || t('name')}</h3>
              {draft.title && <p className="epithet">{draft.title}</p>}
              {draft.pronouns && <small className="pill">{draft.pronouns}</small>}
            </div>
          </div>
          <div>
            <Avatars
              t={t}
              custom={custom}
              code={personas ? undefined : code}
              value={draft.avatar}
              set={(avatar) => set({ ...draft, avatar })}
            />
          </div>
          {!!personas?.length && (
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
          {(['name', 'title', 'pronouns'] as const).map((key) => (
            <label key={key}>
              {t(key === 'title' ? 'epithet' : key)}
              <input
                name={key}
                maxLength={profileLimits[key]}
                required={key === 'name'}
                value={draft[key]}
                onChange={(e) => set({ ...draft, [key]: e.target.value })}
              />
            </label>
          ))}
          <div className="promptExcerpt">
            <span className="sideCaption">{t('promptExcerpt')}</span>
            <p>{excerpt || t('emptyExcerpt')}</p>
          </div>
        </div>
        <div className="studioMain">
          {area('description')}
          {area('appearance')}
          <div className="twoCol">
            {area('personality')}
            {area('speechStyle')}
          </div>
          {area('backstory')}
          {area('notes')}
          {code && <small className="profileNotice">{t('shareProfile')}</small>}
        </div>
      </div>
      {issue && (
        <p className="warning" role="alert">
          {t(issue)}
        </p>
      )}
    </Modal>
  )
}
