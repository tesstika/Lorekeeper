import { useState, type ReactNode } from 'react'
import { Brain, RefreshCw } from 'lucide-react'
import { estimate } from '../domain/context'
import type { T } from '../i18n'
import { Modal } from './Controls'

export function MessageSpeaker({ portrait, role, name }: { portrait: ReactNode; role: string; name: string }) {
  return (
    <div className="speaker">
      {portrait}
      <div>
        <span className="sideCaption">{role}</span>
        <h2>{name}</h2>
      </div>
    </div>
  )
}

type Props = {
  t: T
  speaker: ReactNode
  initial: string
  thought?: string
  maxLength?: number
  regenerate?: boolean
  close: () => void
  save: (text: string, regenerate: boolean, thought?: string) => void | Promise<void>
}

export function MessageEditor({ t, speaker, initial, thought, maxLength, regenerate, close, save }: Props) {
  const [text, setText] = useState(initial)
  const [notes, setNotes] = useState(thought)
  const [busy, wait] = useState(false)
  const changedThought = notes === thought ? undefined : notes
  const body = text + (notes ?? '')
  const disabled =
    busy ||
    (!!maxLength && (!text.trim() || text.length > maxLength) && !(text === initial && changedThought !== undefined))
  async function submit(again = false) {
    wait(true)
    try {
      await save(text, again, changedThought)
    } finally {
      wait(false)
    }
  }
  return (
    <Modal
      className="editTurn"
      title={t('editTurn')}
      translate={t}
      dismiss={close}
      footer={
        <>
          <button className="ghost" onClick={close}>
            {t('cancel')}
          </button>
          <button className={regenerate ? '' : 'primary'} disabled={disabled} onClick={() => submit()}>
            {t('save')}
          </button>
          {regenerate && (
            <button className="primary" disabled={disabled} onClick={() => submit(true)}>
              <RefreshCw />
              {t('saveAndRegen')}
            </button>
          )}
        </>
      }
    >
      <div className="editHead">
        {speaker}
        <small>
          {Array.from(body).length} {t('charCount')} · ≈ {estimate(body)} {t('tokens')}
        </small>
      </div>
      {notes !== undefined && (
        <label className="editThought">
          <span>
            <Brain />
            {t('veil')}
          </span>
          <textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
      )}
      {notes !== undefined && (
        <label className="replyCaption" htmlFor="edited-reply">
          {t('replyText')}
        </label>
      )}
      <textarea
        id="edited-reply"
        aria-label={t('editTurn')}
        autoFocus
        value={text}
        maxLength={maxLength}
        rows={notes === undefined ? 7 : 6}
        onChange={(e) => setText(e.target.value)}
      />
      {regenerate && <p className="editHint">{t('regenWarning')}</p>}
    </Modal>
  )
}
