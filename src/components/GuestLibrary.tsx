import { useState } from 'react'
import { Edit3 } from 'lucide-react'
import { createId, defaults, type Person, type Preset } from '../domain/state'
import type { T } from '../i18n'
import { Choice, Icon, Modal, Range, type Option } from './Controls'
import { RichPersona } from './SeatPersona'
import { RitualCrest } from './Codex'

export const chiaroscuro: Preset = { ...defaults, id: 'prose', name: 'Chiaroscuro', minP: 0, instructions: '' }
type Library = { personas: Person[]; presets: Preset[] }
const storageKey = 'lorekeeper:guest:library:v1'
function read(): Library {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) || 'null')
    if (Array.isArray(data?.personas) && Array.isArray(data?.presets)) return data
  } catch {
    /* Storage may be disabled in private browsing. */
  }
  return { personas: [], presets: [chiaroscuro] }
}
function withItem<T extends { id: string }>(list: T[], item: T) {
  return [...list.filter((p) => p.id !== item.id), item]
}
function SamplingEditor({
  initial,
  t,
  close,
  save
}: {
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
      className="guestSampling"
      footer={
        <>
          <button className="ghost" onClick={close}>
            {t('cancel')}
          </button>
          <button className="primary" disabled={!p.name.trim()} onClick={() => save({ ...p, name: p.name.trim() })}>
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
        {slider('maxTokens', 64, 16384, 64)}
        {slider('topP', 0, 1)}
        {slider('minP', 0, 1)}
        {slider('topK', 0, 1000, 1)}
        {slider('repeat', 0, 2)}
        {slider('frequency', -2, 2)}
        {slider('presence', -2, 2)}
      </div>
      <label>
        {t('presetInstructions')}
        <textarea
          rows={4}
          maxLength={4000}
          value={p.instructions ?? ''}
          onChange={(e) => set({ ...p, instructions: e.target.value })}
        />
      </label>
    </Modal>
  )
}

export function GuestLibrary({
  t,
  persona,
  preset,
  choosePerson,
  choosePreset,
  storageError
}: {
  t: T
  persona: Person
  preset: Preset
  choosePerson: (p: Person) => void
  choosePreset: (p: Preset) => void
  storageError: () => void
}) {
  const [library, set] = useState(read)
  const [person, editPerson] = useState<Person>()
  const [sampling, editSampling] = useState<Preset>()
  // A chat owns a snapshot. Only the selected profile and preset travel with a generation request.
  const personas = withItem(library.personas, persona)
  const presets = withItem(library.presets, preset)
  function store(data: Library) {
    set(data)
    try {
      localStorage.setItem(storageKey, JSON.stringify(data))
    } catch {
      storageError()
    }
  }
  function options(list: (Preset | Person)[], create: string): Option[] {
    return [...list.map((p) => [p.id, p.name] as Option), ['new', '+ ' + create]]
  }
  return (
    <>
      <div className="guestChoice">
        <Choice
          stacked
          translate={t}
          label={t('preset')}
          value={preset.id}
          options={options(presets, t('newSampling'))}
          onChange={(id) =>
            id === 'new'
              ? editSampling({ ...chiaroscuro, id: createId(), name: '' })
              : choosePreset(presets.find((p) => p.id === id)!)
          }
        />
        <Icon title={t('editSampling')} data-action="edit-preset" onClick={() => editSampling(preset)}>
          <Edit3 />
        </Icon>
      </div>
      <div className="guestChoice">
        <Choice
          stacked
          translate={t}
          label={t('persona')}
          value={persona.id}
          options={options(personas, t('newGuestPersona'))}
          onChange={(id) => {
            if (id === 'new') return editPerson({ id: createId(), name: '', description: '' })
            // Keep the original setup persona selectable after a switch.
            if (!library.personas.some((p) => p.id === persona.id)) store({ ...library, personas })
            choosePerson(personas.find((p) => p.id === id)!)
          }}
        />
        <Icon title={t('editPersona')} data-action="edit-persona" onClick={() => editPerson(persona)}>
          <Edit3 />
        </Icon>
      </div>
      {sampling && (
        <SamplingEditor
          t={t}
          initial={sampling}
          close={() => editSampling(undefined)}
          save={(p) => {
            // Editing the built-in creates a reusable copy, keeping the original available in every chat.
            const saved =
              p.id === chiaroscuro.id
                ? { ...p, id: createId(), name: p.name === chiaroscuro.name ? p.name + ' · 2' : p.name }
                : p
            store({ ...library, presets: withItem(library.presets, saved) })
            choosePreset(saved)
            editSampling(undefined)
          }}
        />
      )}
      {person && (
        <RichPersona
          t={t}
          person={person}
          title={t('personaEditor')}
          close={() => editPerson(undefined)}
          save={(p) => {
            store({ ...library, personas: withItem(personas, p) })
            choosePerson(p)
          }}
        />
      )}
    </>
  )
}
