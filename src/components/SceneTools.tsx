import { useRef, useState, type ClipboardEvent, type ReactNode } from 'react'
import { Archive, Flame, ImagePlus, KeyRound, UserMinus, X } from 'lucide-react'
import { Icon, Modal, Mark } from './Controls'
import { api, request } from '../api'
import type { Key, T } from '../i18n'
import type { Lobby, Room } from '../domain/groupPrompt'

type Decision = { title: Key; cta: Key; detail: Key; preview: ReactNode; run: () => unknown }
export function useDecision(t: T) {
  const [item, ask] = useState<Decision>()
  const close = () => ask(undefined)
  const danger = item?.cta !== 'archiveLobby' && item?.cta !== 'newCode'
  const Symbol =
    item?.cta === 'archiveLobby'
      ? Archive
      : item?.cta === 'newCode'
        ? KeyRound
        : item?.cta === 'kick'
          ? UserMinus
          : Flame
  const dialog = item && (
    <Modal
      translate={t}
      dismiss={close}
      className={'eraseModal sceneDecision' + (danger ? '' : ' gentle')}
      title={t(item.title)}
      footer={
        <>
          <button className="ghost" onClick={close}>
            {t('cancel')}
          </button>
          <button
            className={danger ? 'danger' : 'primary'}
            onClick={() => {
              close()
              void item.run()
            }}
          >
            <Symbol />
            {t(item.cta)}
          </button>
        </>
      }
    >
      <div className="ashCrest" aria-hidden="true">
        <span>
          <Symbol />
        </span>
      </div>
      <div className="chroniclePreview">{item.preview}</div>
      <p className="eraseWarning">{t(item.detail)}</p>
    </Modal>
  )
  return { ask, dialog }
}
export type Ask = ReturnType<typeof useDecision>['ask']
export type Listing = Lobby & { seats: number; messageCount: number }
type Manage = 'archive' | 'restore' | 'delete'
export function manageLobby(
  t: T,
  ask: Ask,
  r: Listing | Room,
  action: Manage,
  done: () => void,
  error: (e: unknown) => void
) {
  const path = 'lobbies/' + r.code
  async function run() {
    try {
      if (action === 'delete') await request(path, undefined, undefined, 'DELETE')
      else if (action === 'restore') await api(path + '/restore', {})
      else await api(path + '/action', { type: 'archive' })
      done()
    } catch (e) {
      error(e)
    }
  }
  if (action === 'restore') return void run()
  const archive = action === 'archive'
  ask({
    title: archive ? 'archiveLobby' : 'eraseLobby',
    cta: archive ? 'archiveLobby' : 'deleteLobby',
    detail: archive ? 'archiveWarning' : 'lobbyWarning',
    run,
    preview: (
      <>
        {r.cover ? <img src={'/api/' + path + '/cover?v=' + r.cover} alt="" /> : <Mark className="avatar" />}
        <div>
          <b>{r.title}</b>
          <small>
            {r.code} · {t('seats')} {'seats' in r ? r.seats : r.members.length} / {r.maxParticipants} ·{' '}
            {t('messageCount')} {'messages' in r ? r.messages.length : r.messageCount}
          </small>
        </div>
      </>
    )
  })
}
export async function copyLink(url: string) {
  try {
    await navigator.clipboard.writeText(url)
    return true
  } catch {
    const input = document.createElement('textarea')
    input.value = url
    document.body.append(input)
    try {
      input.select()
      return document.execCommand('copy')
    } catch {
      return false
    } finally {
      input.remove()
    }
  }
}
export function CopyLink({ t, title, url, close }: { t: T; title: Key; url: string; close: () => void }) {
  return (
    <Modal
      title={t(title)}
      translate={t}
      dismiss={close}
      footer={
        <button className="primary" onClick={close}>
          {t('close')}
        </button>
      }
    >
      <input aria-label={t(title)} readOnly value={url} autoFocus onFocus={(e) => e.target.select()} />
    </Modal>
  )
}
export function Pictures({ images, t, remove }: { images?: string[]; t: T; remove?: (i: number) => void }) {
  const [selected, open] = useState('')
  if (!images?.length) return null
  return (
    <div className="images sceneImages">
      {images.map((src, i) => (
        <div key={i}>
          <button onClick={() => open(src)}>
            <img alt={t('image') + ' ' + (i + 1)} src={src} />
          </button>
          {remove && (
            <Icon title={t('remove')} onClick={() => remove(i)}>
              <X />
            </Icon>
          )}
        </div>
      ))}
      {selected && (
        <Modal title={t('image')} className="sceneLightbox" translate={t} dismiss={() => open('')}>
          <img src={selected} alt={t('image')} />
        </Modal>
      )}
    </div>
  )
}
export function usePictures(t: T, path: string, report: (k: Key) => void, disabled: boolean) {
  const [images, set] = useState<string[]>([]),
    [busy, wait] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  async function upload(files: File[]) {
    if (disabled || busy || !files.length) return
    if (
      images.length + files.length > 4 ||
      files.some((f) => !/^image\/(png|jpeg|gif|webp)$/.test(f.type) || f.size > 8 * 1024 * 1024)
    )
      return report('attachmentLimit')
    wait(true)
    try {
      for (const file of files) {
        const result = await api(path + '/upload', file)
        set((prev) => [...prev, result.file])
      }
    } catch {
      report('invalid')
    } finally {
      wait(false)
    }
  }
  function paste(e: ClipboardEvent) {
    if (e.clipboardData.files.length) {
      e.preventDefault()
      void upload(Array.from(e.clipboardData.files))
    }
  }
  const attach = (
    <>
      <input
        hidden
        type="file"
        multiple
        ref={input}
        accept="image/png,image/jpeg,image/gif,image/webp"
        onChange={(e) => {
          void upload(Array.from(e.target.files ?? []))
          e.target.value = ''
        }}
      />
      <Icon
        disabled={disabled || busy || images.length >= 4}
        title={t('attach')}
        onClick={() => input.current?.click()}
      >
        <ImagePlus />
      </Icon>
    </>
  )
  const preview = (
    <Pictures
      t={t}
      images={images.map((file) => (path === 'guest' ? file : '/api/' + path + '/media/' + file))}
      remove={disabled ? undefined : (i) => set((prev) => prev.filter((_, j) => i !== j))}
    />
  )
  return { images, busy, paste, preview, attach, clear: () => set([]) }
}
