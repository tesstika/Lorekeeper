import { useState } from 'react'
import type { Preset } from '../domain/state'
import type { T } from '../i18n'
import { Modal, Range } from './Controls'
import { RitualCrest } from './Codex'

export function SamplingEditor({
  guest = false,
  initial,
  t,
  close,
  save
}: {
  guest?: boolean
  initial: Preset
  t: T
  close: () => void
  save: (p: Preset) => void
}) {
  const [p, set] = useState(initial)
  function slider(
    key: 'temperature' | 'topP' | 'minP' | 'topK' | 'frequency' | 'presence' | 'repeat' | 'maxTokens',
    min: number,
    max: number,
    step = 0.01
  ) {
    const value = p[key] ?? 0
    return (
      <Range
        label={t(key)}
        min={min}
        max={max}
        step={step}
        display={step < 1 ? value.toFixed(2) : String(value)}
        value={value}
        onChange={(v) => set({ ...p, [key]: v })}
      />
    )
  }
  return (
    <Modal
      title={t('samplingPreset')}
      translate={t}
      dismiss={close}
      className={guest ? 'samplingEditor guestSampling' : 'samplingEditor settingsSampling'}
      footer={
        <>
          <button className="ghost" onClick={close}>
            {t('cancel')}
          </button>
          <button
            className="primary"
            disabled={!p.name.trim() || p.maxTokens < 1}
            onClick={() => save({ ...p, name: p.name.trim() })}
          >
            {t('save')}
          </button>
        </>
      }
    >
      <RitualCrest />
      <label>
        {t('name')}
        <input maxLength={80} value={p.name} onChange={(e) => set({ ...p, name: e.target.value })} />
      </label>
      <div className="twoCol">
        {slider('temperature', 0, 2)}
        {guest ? slider('maxTokens', 64, 16384, 64) : slider('maxTokens', 2048, 16384, 2048)}
        {slider('topP', 0, 1)}
        {slider('minP', 0, 1)}
        {slider('topK', 0, 1000, 1)}
        {slider('repeat', 0, 2)}
        {slider('frequency', -2, 2)}
        {slider('presence', -2, 2)}
      </div>
      <label>
        {t(guest ? 'presetInstructions' : 'stops')}
        <textarea
          rows={4}
          maxLength={guest ? 4000 : undefined}
          value={guest ? (p.instructions ?? '') : p.stop}
          onChange={(e) => set({ ...p, [guest ? 'instructions' : 'stop']: e.target.value })}
        />
      </label>
    </Modal>
  )
}
