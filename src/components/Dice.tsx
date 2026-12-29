import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { Dices, Minus, Plus, X } from 'lucide-react'
import { api } from '../api'
import { dice, percentile, type DiceRoll, type Die } from '../domain/dice'
import type { T } from '../i18n'
import { reduced } from '../motion/choreography'
import { Icon } from './Controls'
import './dice.css'

const Table = lazy(() => import('./DiceTable3D'))
const Pending = createContext<string[]>([])

// Only animate newly committed rolls. Loading history or changing rooms never replays them.
export function DiceStage({
  scene,
  rolls,
  children,
  t
}: {
  scene: string
  rolls: DiceRoll[]
  children: ReactNode
  t: T
}) {
  const seen = useRef(new Set<string>())
  const previous = useRef<string>(undefined)
  const [queue, set] = useState<DiceRoll[]>([])
  const next = useCallback(() => set((q) => q.slice(1)), [])
  useLayoutEffect(() => {
    if (previous.current !== scene) {
      previous.current = scene
      seen.current = new Set(rolls.map((x) => x.id))
      set([])
      return
    }
    const fresh = rolls.filter((x) => !seen.current.has(x.id))
    if (fresh.length) {
      fresh.forEach((x) => seen.current.add(x.id))
      if (!reduced.matches) set((q) => [...q, ...fresh])
    }
  }, [scene, rolls])
  useEffect(() => {
    function stop() {
      if (reduced.matches) set([])
    }
    reduced.addEventListener('change', stop)
    return () => reduced.removeEventListener('change', stop)
  }, [])
  const current = queue[0]
  return (
    <Pending.Provider value={queue.map((x) => x.id)}>
      {children}
      {current && !reduced.matches && (
        <Suspense fallback={null}>
          <Table key={current.id} roll={current} done={next} close={t('close')} />
        </Suspense>
      )}
    </Pending.Provider>
  )
}

export function RollCards({ rolls, t }: { rolls?: DiceRoll[]; t: T }) {
  const pending = useContext(Pending)
  return rolls?.map(({ id, die, value, label, total, modifier }) => {
    const critical = die === 'd20' && (value === 20 || value === 1)
    return (
      <div key={id} className="rollCard" data-die={die} data-roll={id} aria-busy={pending.includes(id)}>
        <span className="dieBadge">{die}</span>
        <div className="checkName">
          {label || t('check')}
          {die === 'd100' && <small>{percentile(value).join(' + ')}</small>}
          {critical && (
            <small className={value === 20 ? 'criticalGold' : 'criticalRed'}>
              {t(value === 20 ? 'criticalSuccess' : 'criticalFail')}
            </small>
          )}
        </div>
        <output>
          {!!modifier && (
            <span>
              {value} {modifier > 0 ? '+' : '−'} {Math.abs(modifier)} ={' '}
            </span>
          )}
          {total}
        </output>
      </div>
    )
  })
}

export function DiceButton({
  t,
  path = 'dice/roll',
  roomId,
  disabled,
  onBusy,
  commit,
  report
}: {
  t: T
  path?: string
  roomId?: string
  onBusy?: (busy: boolean) => void
  disabled?: boolean
  commit?: (roll: DiceRoll) => void
  report: (error: unknown) => void
}) {
  const [open, toggle] = useState(false),
    [busy, wait] = useState(false)
  const [die, choose] = useState<Die>('d20'),
    [modifier, adjust] = useState(0),
    [label, write] = useState('')
  const trigger = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLDivElement>(null)
  const latest = useRef(commit)
  latest.current = commit
  useEffect(() => {
    if (!open) return
    function outside(e: PointerEvent) {
      if (!panel.current?.contains(e.target as Node) && !trigger.current?.contains(e.target as Node)) toggle(false)
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        toggle(false)
        trigger.current?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', key)
    }
  }, [open])
  async function send() {
    wait(true)
    onBusy?.(true)
    if (matchMedia('(max-width: 900px)').matches) toggle(false)
    try {
      const result: DiceRoll = await api(path, { die, modifier, label, roomId })
      latest.current?.(result)
      toggle(false)
      trigger.current?.focus({ preventScroll: true })
    } catch (e) {
      report(e)
    } finally {
      wait(false)
      onBusy?.(false)
    }
  }
  return (
    <>
      <button
        className="icon diceButton"
        title={t('dice')}
        aria-label={t('dice')}
        ref={trigger}
        aria-expanded={open}
        onClick={() => toggle(!open)}
        disabled={disabled}
      >
        <Dices />
      </button>
      {open && (
        <div className="diceTray" ref={panel} role="dialog" aria-label={t('dice')}>
          <div className="trayTitle">
            <Dices />
            {t('dice')}
            <Icon title={t('close')} onClick={() => toggle(false)}>
              <X />
            </Icon>
          </div>
          <div className="dieTypes">
            {dice.map((d) => (
              <button key={d} data-die={d} aria-pressed={die === d} onClick={() => choose(d)}>
                {d}
              </button>
            ))}
          </div>
          <div className="checkTypes">
            {(['success', 'luck', 'perception', 'persuasion'] as const).map((key) => (
              <button key={key} aria-pressed={label === t(key)} onClick={() => write(label === t(key) ? '' : t(key))}>
                {t(key)}
              </button>
            ))}
          </div>
          <input
            aria-label={t('rollLabel')}
            maxLength={80}
            placeholder={t('rollLabel')}
            value={label}
            onChange={(e) => write(e.target.value)}
          />
          <div className="trayBottom">
            <div role="group" aria-label={t('modifier')}>
              <Icon title="−" disabled={modifier <= -20} onClick={() => adjust(modifier - 1)}>
                <Minus />
              </Icon>
              <button title={t('modifier')} onClick={() => adjust(0)}>
                {modifier > 0 ? '+' : ''}
                {modifier}
              </button>
              <Icon title="+" disabled={modifier >= 20} onClick={() => adjust(modifier + 1)}>
                <Plus />
              </Icon>
            </div>
            <button className="primary" data-action="roll" disabled={busy || disabled} onClick={send}>
              {t('roll')} ✦
            </button>
          </div>
        </div>
      )}
    </>
  )
}
