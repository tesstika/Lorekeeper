import type { Mode, Model, Provider } from './capabilities.ts'
import type { Character, Chat, State, Person } from './state.ts'
import { personaBlock, planContext } from './context.ts'

export type Seat = Partial<Pick<Person,'description'|'personality'|'speechStyle'|'backstory'|'notes'>> & {
  id: string
  kind: 'human' | 'ai'
  role: 'host' | 'guest' | 'ai'
  name: string
  title: string
  pronouns: string
  appearance: string
  avatar: string
  characterId?: string
  provider?: Provider
  model?: string
  thinkingMode?: Mode | 'twoPass'
  budget?: number
  note?: string
}
export type GroupMessage = {
  id: string
  memberId: string
  images?: string[]
  senderName: string
  senderKind: 'human' | 'ai' | 'system'
  senderAvatar: string
  text: string
  thought: string
  model: string
  reasoningHidden: boolean
  createdAt: number
  editedAt?: number
}
export type Lobby = {
  temperature?: number
  cover?: string|null
  id: string
  code: string
  title: string
  scenario: string
  maxParticipants: number
  turnMode: 'manual' | 'queue'
  autoReply: boolean
  locked: boolean
  status: 'active' | 'archived'
  hostMemberId: string
}
export type Room = Lobby & {
  members: Seat[]
  messages: GroupMessage[]
  online: string[]
  typing: string[]
  queue: string[]
  live?: GroupMessage
}
export function groupPrompt(
  s: State,
  chat: Chat,
  m: Model,
  room: Pick<Room, 'scenario' | 'members' | 'messages'>,
  actor: Seat,
  card: Character
) {
  const others = room.members.filter((p) => p.id !== actor.id).map((p) => p.name)
  const cast = room.members.map((p) => {
    const identity = [p.name, p.role, p.title, p.pronouns, p.appearance, p.note].filter(Boolean).join(' · ')
    if (p.kind !== 'human') return identity
    const details = personaBlock({ ...p, title: '', pronouns: '', appearance: '', description: p.description ? 'Description: ' + p.description : '' })
    return details ? identity + '\n  ' + details.replaceAll('\n', '\n  ') : identity
  })
  const recent = room.messages
    .slice(-8)
    .map((x) => x.text)
    .join('\n')
    .toLowerCase()
  const entries = card.original?.data?.character_book?.entries
  const lore = Array.isArray(entries)
    ? entries
        .filter(
          (e) =>
            e.enabled !== false &&
            (e.constant ||
              (Array.isArray(e.keys) && e.keys.some((key: string) => recent.includes(String(key).toLowerCase()))))
        )
        .map((e) => e.content)
    : []
  const character = [
    card.name,
    card.tagline,
    personaBlock(card),
    card.behavior,
    card.likes && 'Likes: ' + card.likes,
    card.dislikes && 'Dislikes: ' + card.dislikes,
    card.scenario,
    card.first_mes,
    ...(card.alternate_greetings ?? []),
    card.mes_example,
    card.system_prompt,
    ...lore,
    card.post_history_instructions,
    actor.note && 'Director: ' + actor.note
  ]
    .filter(Boolean)
    .join('\n')
    .replaceAll('{{char}}', actor.name)
    .replaceAll('{{user}}', room.messages.at(-1)?.senderName || others[0])
  const content = [
    'Shared world\n' + (room.scenario || 'Improvise from the current scene.'),
    'Active scene cast\n' + cast.join('\n'),
    'Character card\n' + character,
    'Identity lock\nYou are exclusively ' +
      actor.name +
      '. Write only ' +
      actor.name +
      "'s actions and dialogue. Never speak or act for other participants (" +
      others.join(', ') +
      '). Address the current speaker naturally. Omit the speaker prefix.'
  ].join('\n\n')
  const messages: Chat["messages"] = room.messages.map((x) => ({
    id: x.id,
    role: x.memberId === actor.id ? ('assistant' as const) : ('user' as const),
    images: x.images,
    text: '[' + x.senderName + ']: ' + x.text
  }))
  if (messages.at(-1)?.role !== 'user')
    messages.push({ id: 'cue', role: 'user', text: 'Continue the scene as ' + actor.name + '.' })
  return planContext(s, { ...chat, messages }, m, { role: 'system', content }, [], (v) => v)
}
