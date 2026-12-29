import { randomInt, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { dice, parseRoll, type DiceRoll, type RollSpec } from '../src/domain/dice.ts'
import type { Emit } from './stream.ts'

export const rollSpec = z.object({
  die: z.enum(dice),
  modifier: z.number().int().min(-20).max(20).default(0),
  label: z.string().trim().max(80).default('')
})
export function roll(spec: RollSpec): DiceRoll {
  const value = randomInt(1, Number(spec.die.slice(1)) + 1)
  return { ...spec, id: randomUUID(), value, total: value + spec.modifier }
}

// Hold just a possible tag across provider frames. Hidden reasoning cannot trigger rolls.
export function rollStream(emit: Emit) {
  const pending = { delta: '', thought_delta: '' }
  const prefix = '[[roll:'
  let count = 0
  function push(kind: keyof typeof pending, text: string, final = false) {
    let rest = pending[kind] + text
    pending[kind] = ''
    while (rest) {
      const i = rest.toLowerCase().indexOf(prefix)
      if (i < 0) {
        let n = final ? 0 : Math.min(rest.length, prefix.length - 1)
        while (n && !prefix.startsWith(rest.slice(-n).toLowerCase())) n--
        pending[kind] = rest.slice(rest.length - n)
        rest = rest.slice(0, rest.length - n)
        if (rest) emit(kind, rest)
        return
      }
      if (i) emit(kind, rest.slice(0, i))
      rest = rest.slice(i)
      const end = rest.indexOf(']]')
      if (end < 0) {
        if (!final && rest.length < 256) pending[kind] = rest
        return
      }
      const spec = parseRoll(rest.slice(0, end + 2))
      if (spec && kind === 'delta' && count++ < 4) emit('roll', roll(spec))
      rest = rest.slice(end + 2)
    }
  }
  return {
    emit(kind: string, value: unknown) {
      if (kind === 'delta' || kind === 'thought_delta') push(kind, String(value))
      else emit(kind, value)
    },
    finish() {
      push('delta', '', true)
      push('thought_delta', '', true)
    }
  }
}
