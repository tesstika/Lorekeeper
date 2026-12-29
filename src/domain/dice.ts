export const dice = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100'] as const
export type Die = (typeof dice)[number]
export type RollSpec = { die: Die; modifier: number; label: string }
export type DiceRoll = RollSpec & {
  id: string
  value: number
  total: number
}
export function percentile(value: number) {
  return [String(Math.floor((value % 100) / 10) * 10).padStart(2, '0'), String(value % 10)]
}
export function rollText(roll: DiceRoll) {
  const { die, modifier, label, value, total } = roll
  return [label, die, modifier ? value + (modifier > 0 ? ' + ' : ' − ') + Math.abs(modifier) + ' = ' + total : total]
    .filter(Boolean)
    .join(' · ')
}
export const rollInstruction =
  'For an uncertain action, optionally request a check like [[roll:d20 | Luck check]] or [[roll:d100+5 | Perception]]. Use d4, d6, d8, d10, d12, d20 or d100. Never invent the result.'

export function parseRoll(tag: string): RollSpec | undefined {
  const match = /^\[\[roll:\s*(d\d+)([+-]\d{1,2})?\s*(?:\|\s*([^\[\]\r\n]{0,80}))?\]\]$/i.exec(tag)
  if (!match) return
  const die = match[1].toLowerCase() as Die
  const modifier = Number(match[2] ?? 0)
  if (dice.includes(die) && Math.abs(modifier) <= 20) return { die, modifier, label: match[3]?.trim() ?? '' }
}
