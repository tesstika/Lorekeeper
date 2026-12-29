import type { DiceRoll } from './dice.ts'
import type { Mode, Model, Provider } from './capabilities.ts'
import type { Character, Chat, State, Person, LobbyRoom } from './state.ts'
import { personaBlock, planContext } from './context.ts'

export type Seat = Partial<Pick<Person, 'description' | 'personality' | 'speechStyle' | 'backstory' | 'notes'>> & {
  id: string
  roomId?: string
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
  roomId?: string
  systemKind?: 'scene_resumed'
  rolls?: DiceRoll[]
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
  cover?: string | null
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
  roomId: string
  rooms: LobbyRoom[]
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
  room: Pick<Room, 'scenario' | 'members' | 'messages'> & { rooms?: LobbyRoom[] },
  actor: Seat,
  card: Character
) {
  const current = room.rooms?.find((r) => r.id === actor.roomId)
  const elsewhere = room.rooms?.filter((r) => r.id !== actor.roomId).map((r) => r.name)
  const present = room.members.filter((p) => p.roomId === actor.roomId)
  const history = room.messages.filter((m) => m.roomId === actor.roomId)
  const others = present.filter((p) => p.id !== actor.id).map((p) => p.name)
  const cast = present.map((p) => {
    const identity = [p.name, p.role, p.title, p.pronouns, p.appearance, p.note].filter(Boolean).join(' · ')
    if (p.kind !== 'human') return identity
    const details = personaBlock({
      ...p,
      title: '',
      pronouns: '',
      appearance: '',
      description: p.description ? 'Description: ' + p.description : ''
    })
    return details ? identity + '\n  ' + details.replaceAll('\n', '\n  ') : identity
  })
  const recent = history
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
    .replaceAll('{{user}}', history.at(-1)?.senderName || others[0] || 'the narrator')
  const content = [
    'Shared world\n' + (room.scenario || 'Improvise from the current scene.'),
    current && 'Current room: ' + current.name + '\n' + current.description,
    elsewhere?.length && 'Other rooms (out of sight and earshot): ' + elsewhere.join(', '),
    'Active scene cast\n' + cast.join('\n'),
    'Character card\n' + character,
    'Identity lock\nYou are exclusively ' +
      actor.name +
      '. Write only ' +
      actor.name +
      "'s actions and dialogue. Never speak or act for other participants (" +
      others.join(', ') +
      '). Address the current speaker naturally. Omit the speaker prefix.'
  ]
    .filter(Boolean)
    .join('\n\n')
  const messages: Chat['messages'] = history.map((x) => ({
    id: x.id,
    role: x.memberId === actor.id ? ('assistant' as const) : ('user' as const),
    images: x.images,
    rolls: x.rolls,
    text:
      x.systemKind === 'scene_resumed'
        ? '[Scene resumed: ' + x.senderName + ' entered]'
        : '[' + x.senderName + ']: ' + x.text
  }))
  if (messages.at(-1)?.role !== 'user')
    messages.push({ id: 'cue', role: 'user', text: 'Continue the scene as ' + actor.name + '.' })
  return planContext(s, { ...chat, messages }, m, { role: 'system', content }, [], (v) => v)
}
