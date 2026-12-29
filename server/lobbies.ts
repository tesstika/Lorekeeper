import type { Express, Request, Response } from 'express'
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { efforts, providers } from '../src/domain/capabilities.ts'
import { groupPrompt, type Lobby, type Seat, type GroupMessage, type Room } from '../src/domain/groupPrompt.ts'
import type { Character, Chat } from '../src/domain/state.ts'
import { chatImage, type Storage } from './storage.ts'
import { rollSpec, roll } from './dice.ts'
import { cookie } from './access.ts'
import { generate, lookup } from './providers.ts'

import { avatar, newProfile as profile, profile as fields } from './profile.ts'

const profilePatch = fields.extend({ avatar: z.string().max(64) }).partial()
const mode = z.enum(['manual', 'queue'])
const slot = z.object({
  characterId: z.string(),
  provider: z.enum(providers),
  model: z.string().trim().min(1).max(256),
  thinkingMode: z.enum(['auto', 'off', 'on', 'twoPass', 'budget', ...efforts]).default('auto'),
  budget: z.number().int().min(1).max(131072).default(1024),
  note: z.string().max(1024).default('')
})
const cover = z
  .string()
  .regex(/^[a-f0-9]{32}$/)
  .nullable()
const create = z.object({
  cover: cover.optional(),
  temperature: z.number().min(0).max(2).optional(),
  title: z.string().trim().min(1).max(120),
  scenario: z.string().max(12000).default(''),
  maxParticipants: z.number().int().min(3).max(5).default(4),
  turnMode: mode.default('manual'),
  autoReply: z.boolean().default(false),
  personaId: z.string().optional(),
  host: profile.optional(),
  roster: z.array(slot).min(1).max(4)
})
const edit = z.object({
  title: create.shape.title.optional(),
  scenario: z.string().max(12000).optional(),
  maxParticipants: z.number().int().min(3).max(5).optional(),
  turnMode: mode.optional(),
  cover: cover.optional(),
  temperature: z.number().min(0).max(2).optional(),
  aiMembers: z
    .array(
      z.object({
        id: z.string().min(1).optional(),
        directorNote: z.string().max(1024).optional(),
        characterId: z.string().optional(),
        provider: slot.shape.provider.optional(),
        model: slot.shape.model.optional(),
        thinkingMode: z.string().optional(),
        budget: z.number().optional(),
        note: z.string().optional()
      })
    )
    .min(1)
    .max(4)
    .optional()
})
const message = z.string().trim().min(1).max(16000)
const action = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('message'),
    text: z.string().trim().max(16000).default(''),
    images: z
      .array(z.string().regex(/^[a-f0-9]{32}\.webp$/))
      .max(4)
      .default([])
  }),
  z.object({ type: z.literal('typing'), active: z.boolean() }),
  z.object({ type: z.literal('edit'), id: z.string(), text: message }),
  z.object({ type: z.literal('delete'), id: z.string() }),
  z.object({ type: z.literal('leave') }),
  z.object({ type: z.literal('kick'), id: z.string() }),
  z.object({ type: z.literal('lock'), locked: z.boolean() }),
  z.object({ type: z.literal('rotate') }),
  z.object({ type: z.literal('archive') }),
  z.object({ type: z.literal('director'), turnMode: mode, autoReply: z.boolean() }),
  z.object({ type: z.literal('speak'), id: z.string() }),
  z.object({ type: z.literal('stop') })
])
const hash = (token: string) => createHash('sha256').update(token).digest('hex')
const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
function director() {
  return {
    queue: [] as string[],
    live: undefined as GroupMessage | undefined,
    controller: undefined as AbortController | undefined,
    next: 0
  }
}
function hub() {
  return {
    polling: new Map<string, NodeJS.Timeout>(),
    clients: new Map<Response, string>(),
    typing: new Map<string, NodeJS.Timeout>(),
    locations: new Map<string, string>(),
    scenes: new Map<string, ReturnType<typeof director>>(),
    deleted: false,
    sequence: 0
  }
}
type Hub = ReturnType<typeof hub>
function scene(h: Hub, roomId: string) {
  let d = h.scenes.get(roomId)
  if (!d) h.scenes.set(roomId, (d = director()))
  return d
}
function send(res: Response, id: number, event: string, data: unknown) {
  if (!res.destroyed && !res.writableEnded)
    res.write('id: ' + id + '\nevent: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n')
}
function broadcast(h: Hub, event: string, data: unknown, roomId?: string) {
  h.sequence++
  for (const [res, user] of h.clients)
    if (!roomId || h.locations.get(user) === roomId) send(res, h.sequence, event, data)
}
function announce(h: Hub, event: string) {
  for (const [client, user] of h.clients) send(client, ++h.sequence, event, presence(h, h.locations.get(user)))
}
function presence(h: Hub, roomId?: string) {
  return {
    online: [...new Set([...h.clients.values(), ...h.polling.keys()])],
    typing: [...h.typing.keys()].filter((id) => h.locations.get(id) === roomId)
  }
}
function typing(h: Hub, id: string, active: boolean) {
  const last = h.typing.get(id)
  clearTimeout(last)
  if (active)
    h.typing.set(
      id,
      setTimeout(() => typing(h, id, false), 4000)
    )
  else h.typing.delete(id)
  if (!!last !== active) announce(h, 'typing')
}
function newMessage(p: Seat, text = ''): GroupMessage {
  return {
    id: randomUUID(),
    roomId: p.roomId,
    memberId: p.id,
    senderName: p.name,
    senderKind: p.kind,
    senderAvatar: p.avatar,
    text,
    thought: '',
    model: p.model ?? '',
    reasoningHidden: false,
    createdAt: Date.now()
  }
}
function fail(res: Response, error = 'invalid', status = 400) {
  return res.status(status).json({ error })
}

export function lobbyRoutes(app: Express, db: Storage, owner: (req: Request) => boolean) {
  const sql = db.db,
    hubs = new Map<string, Hub>()
  function nextCode() {
    let code = ''
    do {
      code = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('')
    } while (sql.prepare('SELECT 1 FROM lobbies WHERE code=?').get(code))
    return code
  }
  function lobby(code: string, byId = false) {
    const row = sql.prepare(byId ? 'SELECT * FROM lobbies WHERE id=?' : 'SELECT * FROM lobbies WHERE code=?').get(code)
    return row ? ({ ...row, locked: !!row.locked, autoReply: !!row.autoReply } as unknown as Lobby) : undefined
  }
  function members(id: string) {
    return sql
      .prepare(
        `SELECT id,roomId,kind,role,name,title,pronouns,appearance,avatar,characterId,provider,model,
 thinkingMode,budget,note,description,personality,speechStyle,backstory,notes FROM lobby_members WHERE lobbyId=? ORDER BY seatOrder`
      )
      .all(id) as unknown as Seat[]
  }
  function currentMemberId(req: Request, room: Lobby) {
    if (owner(req)) return room.hostMemberId
    const token = cookie(req, 'lk_' + room.id)
    if (!token) return undefined
    const guest = sql
      .prepare("SELECT id FROM lobby_members WHERE lobbyId=? AND tokenHash=? AND role='guest'")
      .get(room.id, hash(token))
    return guest && String(guest.id)
  }
  function rooms(id: string) {
    return sql
      .prepare(
        `SELECT r.id,r.lobbyId,r.name,r.description,r.isDefault,r.dormant,r.createdAt,r.updatedAt,
      (SELECT count(*) FROM lobby_messages WHERE roomId=r.id AND senderKind<>'system') AS messageCount
      FROM lobby_rooms r WHERE lobbyId=? ORDER BY isDefault DESC,createdAt,rowid`
      )
      .all(id)
      .map((r) => ({ ...r, isDefault: !!r.isDefault, dormant: !!r.dormant })) as unknown as Room['rooms']
  }
  function snapshot(id: string, h: Hub, roomId: string): Room {
    const d = scene(h, roomId)
    const row = sql.prepare('SELECT * FROM lobbies WHERE id=?').get(id)!
    const messages = sql
      .prepare('SELECT * FROM lobby_messages WHERE lobbyId=? AND roomId=? ORDER BY createdAt,rowid')
      .all(id, roomId)
      .map((row) => ({
        ...row,
        rolls: JSON.parse(String(row.rolls)),
        images: JSON.parse(String(row.images)),
        reasoningHidden: !!row.reasoningHidden
      }))
    return {
      ...row,
      locked: !!row.locked,
      autoReply: !!row.autoReply,
      roomId,
      rooms: rooms(id),
      members: members(id),
      messages,
      ...presence(h, roomId),
      queue: d.queue,
      live: d.live
    } as unknown as Room
  }
  function sync(id: string, h: Hub, event: string, changedRoom?: string) {
    sql.prepare('UPDATE lobbies SET updatedAt=? WHERE id=?').run(Date.now(), id)
    h.locations = new Map(members(id).map((p) => [p.id, p.roomId!]))
    const snapshots = new Map<string, Room>()
    let summary: Room['rooms'] | undefined
    for (const [client, user] of h.clients) {
      const rid = h.locations.get(user)
      if (!rid) continue
      if (changedRoom && rid !== changedRoom) {
        summary ??= rooms(id)
        send(client, ++h.sequence, 'rooms', summary)
        continue
      }
      if (!snapshots.has(rid)) snapshots.set(rid, snapshot(id, h, rid))
      send(client, ++h.sequence, event, snapshots.get(rid))
    }
  }
  function insertSeat(id: string, p: Seat, order: number, token?: string, card?: Character) {
    sql
      .prepare(
        `INSERT INTO lobby_members (id,lobbyId,kind,role,name,title,pronouns,appearance,avatar,characterId,provider,model,thinkingMode,budget,note,card,tokenHash,seatOrder,joinedAt,description,personality,speechStyle,backstory,notes,roomId)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      )
      .run(
        p.id,
        id,
        p.kind,
        p.role,
        p.name,
        p.title,
        p.pronouns,
        p.appearance,
        p.avatar,
        p.characterId ?? null,
        p.provider ?? null,
        p.model ?? null,
        p.thinkingMode ?? null,
        p.budget ?? null,
        p.note ?? null,
        card ? JSON.stringify(card) : null,
        token ? hash(token) : null,
        order,
        Date.now(),
        p.description ?? '',
        p.personality ?? '',
        p.speechStyle ?? '',
        p.backstory ?? '',
        p.notes ?? '',
        p.roomId ?? rooms(id)[0].id
      )
  }
  function writeMessage(id: string, m: GroupMessage) {
    sql
      .prepare(
        'INSERT INTO lobby_messages(id,lobbyId,memberId,senderName,senderKind,senderAvatar,text,thought,model,reasoningHidden,createdAt,editedAt,images,roomId,systemKind,rolls) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
      )
      .run(
        m.id,
        id,
        m.memberId,
        m.senderName,
        m.senderKind,
        m.senderAvatar,
        m.text,
        m.thought,
        m.model,
        +m.reasoningHidden,
        m.createdAt,
        null,
        JSON.stringify(m.images ?? []),
        m.roomId!,
        m.systemKind ?? null,
        JSON.stringify(m.rolls ?? [])
      )
  }
  function insertMessage(id: string, m: GroupMessage) {
    sql.exec('BEGIN IMMEDIATE')
    try {
      // AI replies can finish after a human message. Order by commit time, with rowid breaking ties.
      m.createdAt = Date.now()
      const pending = sql.prepare('SELECT pendingResumeBy FROM lobby_rooms WHERE id=?').get(m.roomId!)?.pendingResumeBy
      if (pending) {
        const last = sql
          .prepare(
            `SELECT systemKind FROM lobby_messages WHERE roomId=?
          ORDER BY createdAt DESC,rowid DESC LIMIT 1`
          )
          .get(m.roomId!)
        if (
          last &&
          last.systemKind !== 'scene_resumed' &&
          sql.prepare("SELECT 1 FROM lobby_messages WHERE roomId=? AND senderKind<>'system' LIMIT 1").get(m.roomId!)
        ) {
          const { memberId, senderName, senderAvatar } = JSON.parse(String(pending))
          writeMessage(id, {
            id: randomUUID(),
            roomId: m.roomId,
            memberId,
            senderName,
            senderAvatar,
            senderKind: 'system',
            systemKind: 'scene_resumed',
            text: '',
            thought: '',
            model: '',
            reasoningHidden: false,
            createdAt: m.createdAt
          })
        }
        sql
          .prepare('UPDATE lobby_rooms SET dormant=0,pendingResumeBy=NULL,updatedAt=? WHERE id=?')
          .run(m.createdAt, m.roomId!)
      }
      writeMessage(id, m)
      sql.exec('COMMIT')
    } catch (error) {
      sql.exec('ROLLBACK')
      throw error
    }
  }

  // A visit lasts until the last seat leaves, even across disconnects or a server restart.
  function reconcile(id: string) {
    const cast = members(id)
    for (const room of rooms(id)) {
      const entrant = cast.find((p) => p.roomId === room.id)
      if (!entrant) {
        sql
          .prepare(
            `UPDATE lobby_rooms SET dormant=1,pendingResumeBy=NULL,updatedAt=?
          WHERE id=? AND (dormant=0 OR pendingResumeBy IS NOT NULL)`
          )
          .run(Date.now(), room.id)
      } else if (room.dormant) {
        // Keep the first entrant until someone speaks or rolls. Empty rooms need no separator.
        const pending = room.messageCount
          ? JSON.stringify({ memberId: entrant.id, senderName: entrant.name, senderAvatar: entrant.avatar })
          : null
        sql
          .prepare(
            `UPDATE lobby_rooms SET dormant=?,pendingResumeBy=?,updatedAt=?
          WHERE id=? AND pendingResumeBy IS NULL`
          )
          .run(+(pending !== null), pending, Date.now(), room.id)
      }
    }
  }

  const details = z.object({
    name: z.string().trim().min(1).max(48),
    description: z.string().trim().max(512).default('')
  })
  app.all(
    ['/api/lobbies/:code/rooms', '/api/lobbies/:code/rooms/:roomId', '/api/lobbies/:code/rooms/:roomId/move'],
    (req, res) => {
      const { code, roomId } = req.params as Record<string, string>
      const lobbyRow = lobby(code.toUpperCase())
      if (!lobbyRow) return fail(res, 'missingLobby', 404)
      const me = currentMemberId(req, lobbyRow)
      const host = me === lobbyRow.hostMemberId
      if (!me || (!host && req.method !== 'POST')) return fail(res, 'invalid', 403)
      if (lobbyRow.status !== 'active') return fail(res, 'closedLobby', 409)
      const id = lobbyRow.id,
        h = hubs.get(id) ?? hub(),
        list = rooms(id)
      const target = list.find((r) => r.id === roomId)
      if (roomId && !target) return fail(res, 'invalid', 404)
      const moving = /\/move\/?$/.test(req.path)
      if (moving && req.method !== 'POST') return fail(res)
      const now = Date.now()
      const rid = roomId || randomUUID()
      let update: () => void
      let after = () => {}
      if (!roomId && req.method === 'POST') {
        if (list.length >= 12) return fail(res, 'roomLimit', 409)
        const data = details.parse(req.body)
        update = () => {
          sql
            .prepare('INSERT INTO lobby_rooms(id,lobbyId,name,description,createdAt,updatedAt) VALUES(?,?,?,?,?,?)')
            .run(rid, id, data.name, data.description, now, now)
        }
      } else if (target && moving) {
        const { memberId } = z.object({ memberId: z.string().default('self') }).parse(req.body ?? {})
        const p = members(id).find((p) => p.id === (memberId === 'self' ? me : memberId))
        if (!p || (!host && p.id !== me)) return fail(res, 'invalid', 403)
        if (p.roomId === rid) return res.json(true)
        const origin = h.scenes.get(p.roomId!)
        if (origin?.live?.memberId === p.id) return fail(res, 'busy', 409)
        update = () => {
          sql.prepare('UPDATE lobby_members SET roomId=? WHERE id=?').run(rid, p.id)
        }
        after = () => {
          typing(h, p.id, false)
          if (origin) origin.queue = origin.queue.filter((x) => x !== p.id)
        }
      } else if (target && req.method === 'PATCH') {
        const data = details.parse({ ...target, ...req.body })
        update = () => {
          sql
            .prepare('UPDATE lobby_rooms SET name=?,description=?,updatedAt=? WHERE id=?')
            .run(data.name, data.description, now, rid)
        }
      } else if (target && req.method === 'DELETE') {
        if (target.isDefault) return fail(res, 'invalid', 409)
        if (h.scenes.get(rid)?.controller) return fail(res, 'busy', 409)
        const occupants = members(id).filter((p) => p.roomId === rid)
        update = () => {
          sql.prepare('UPDATE lobby_members SET roomId=? WHERE roomId=?').run(list[0].id, rid)
          sql
            .prepare(
              `DELETE FROM lobby_media WHERE lobbyId=? AND file IN (
            SELECT i.value FROM lobby_messages m,json_each(m.images) i WHERE m.roomId=?
          ) AND NOT EXISTS (
            SELECT 1 FROM lobby_messages m,json_each(m.images) i WHERE m.lobbyId=? AND m.roomId<>? AND i.value=lobby_media.file
          )`
            )
            .run(id, rid, id, rid)
          sql.prepare('DELETE FROM lobby_messages WHERE roomId=?').run(rid)
          sql.prepare('DELETE FROM lobby_rooms WHERE id=?').run(rid)
        }
        after = () => {
          for (const p of occupants) typing(h, p.id, false)
          h.scenes.delete(rid)
        }
      } else return fail(res)
      sql.exec('BEGIN IMMEDIATE')
      try {
        update()
        reconcile(id)
        sql.exec('COMMIT')
      } catch (error) {
        sql.exec('ROLLBACK')
        throw error
      }
      after()
      sync(id, h, 'lobby_updated')
      return res.status(roomId ? 200 : 201).json(rooms(id).find((r) => r.id === rid) ?? true)
    }
  )
  function release(id: string, h: Hub) {
    if (
      !h.clients.size &&
      !h.polling.size &&
      ![...h.scenes.values()].some((d) => d.controller) &&
      !h.typing.size &&
      hubs.get(id) === h
    )
      hubs.delete(id)
  }
  function speakerContext(room: Room, ai: Seat) {
    const card = JSON.parse(
      String(sql.prepare('SELECT card FROM lobby_members WHERE id=?').get(ai.id)!.card)
    ) as Character
    const chat: Chat = {
      id: room.id,
      title: room.title,
      character: card.id,
      provider: ai.provider!,
      model: ai.model!,
      mode: ai.thinkingMode === 'twoPass' ? 'auto' : ai.thinkingMode,
      stepped: ai.thinkingMode === 'twoPass',
      budget: ai.budget,
      temperature: room.temperature,
      messages: []
    }
    return { chat, card }
  }

  app.get('/api/lobbies/:code/prompt-preview', (req, res) => {
    if (!owner(req)) return fail(res, 'invalid', 403)
    const lobbyRow = lobby(req.params.code.toUpperCase())
    if (!lobbyRow) return fail(res, 'missingLobby', 404)
    const { id } = lobbyRow
    const { roomId, aiId } = z.object({ roomId: z.string(), aiId: z.string().optional() }).parse(req.query)
    if (!sql.prepare('SELECT 1 FROM lobby_rooms WHERE lobbyId=? AND id=?').get(id, roomId))
      return fail(res, 'invalid', 404)
    const room = snapshot(id, hubs.get(id) ?? hub(), roomId)
    const actors = room.members.filter((p) => p.kind === 'ai')
    const ai =
      aiId === undefined ? (actors.find((p) => p.roomId === roomId) ?? actors[0]) : actors.find((p) => p.id === aiId)
    if (!ai) return fail(res, 'invalid', 404)
    const { chat, card } = speakerContext(room, ai)
    const { state } = db.snapshot()
    const model = lookup(chat, db.catalog(), state)
    const { messages, system, history, reserve, available, window, dropped, overflow } = groupPrompt(
      state,
      chat,
      model,
      room,
      // Scope the prompt to the requested room without adding the speaker to its actual cast.
      { ...ai, roomId },
      card
    )
    res.json({ messages, system, history, reserve, available, window, dropped, overflow })
  })

  async function run(id: string, h: Hub, roomId: string) {
    const d = scene(h, roomId)
    if (d.controller) return
    while (d.queue.length) {
      const room = snapshot(id, h, roomId),
        speaker = d.queue.shift()
      const ai = room.members.find((p) => p.roomId === roomId && p.id === speaker && p.kind === 'ai')
      if (!ai || room.status === 'archived') break
      const ac = (d.controller = new AbortController())
      const live = (d.live = newMessage(ai))
      broadcast(h, 'start', { live, queue: d.queue }, roomId)
      try {
        const { chat, card } = speakerContext(room, ai)
        await generate(
          db,
          db.snapshot().state,
          chat,
          ac.signal,
          (type, data) => {
            if (ac.signal.aborted) return
            if (type === 'roll') live.rolls = [...(live.rolls ?? []), data]
            if (type === 'meta' && data.code === 'reasoning_forced_hidden') live.reasoningHidden = true
            if (type === 'delta' || type === 'thought_delta') {
              const field = type === 'delta' ? 'text' : 'thought'
              live[field] += data
              broadcast(h, type === 'delta' ? 'delta' : 'thought', data, roomId)
            }
          },
          (s, c, m) => groupPrompt(s, c, m, room, ai, card),
          (file) => Buffer.from(media(id, file)!.bytes as Uint8Array)
        )
        if (!ac.signal.aborted && (live.text || live.thought || live.rolls?.length)) insertMessage(id, live)
      } catch (e) {
        if (!ac.signal.aborted) {
          const code = e instanceof Error ? e.message : ''
          broadcast(
            h,
            'issue',
            ['noVision', 'needKey', 'needHelper', 'overflow', 'ollamaOffline'].includes(code) ? code : 'providerError',
            roomId
          )
          d.queue.length = 0
        }
      } finally {
        d.controller = undefined
        d.live = undefined
        if (!h.deleted) sync(id, h, 'done', roomId)
      }
    }
    release(id, h)
  }
  app.get('/api/lobbies', (req, res) => {
    if (!owner(req)) return fail(res, 'invalid', 403)
    res.json(
      sql
        .prepare(
          `SELECT l.*,count(m.id) AS seats,(SELECT count(*) FROM lobby_messages WHERE lobbyId=l.id AND senderKind<>'system') AS messageCount FROM lobbies l JOIN lobby_members m ON l.id=m.lobbyId
 GROUP BY l.id ORDER BY updatedAt DESC`
        )
        .all()
    )
  })
  app.post('/api/lobbies', (req, res) => {
    if (!owner(req)) return fail(res, 'invalid', 403)
    const data = create.parse(req.body),
      state = db.snapshot().state
    const host = data.personaId ? state.personas.find((p) => p.id === data.personaId) : data.host
    if (
      !host ||
      data.roster.length >= data.maxParticipants ||
      new Set(data.roster.map((x) => x.characterId)).size !== data.roster.length
    )
      return fail(res)
    const id = randomUUID(),
      code = nextCode(),
      hostId = randomUUID(),
      now = Date.now()
    const cards = data.roster.map((slot) => state.characters.find((c) => c.id === slot.characterId))
    if (cards.some((c) => !c)) return fail(res)
    if (data.cover) db.cover(data.cover)
    sql.exec('BEGIN IMMEDIATE')
    try {
      sql
        .prepare(
          `INSERT INTO lobbies(id,code,title,scenario,maxParticipants,turnMode,autoReply,hostMemberId,createdAt,updatedAt,temperature)
 VALUES(?,?,?,?,?,?,?,?,?,?,?)`
        )
        .run(
          id,
          code,
          data.title,
          data.scenario,
          data.maxParticipants,
          data.turnMode,
          +(data.turnMode === 'queue' && data.autoReply),
          hostId,
          now,
          now,
          data.temperature ?? 0.85
        )
      sql
        .prepare(
          "INSERT INTO lobby_rooms(id,lobbyId,name,isDefault,dormant,createdAt,updatedAt) VALUES(?,?,'Main hall',1,0,?,?)"
        )
        .run(randomUUID(), id, now, now)
      insertSeat(
        id,
        {
          id: hostId,
          kind: 'human',
          role: 'host',
          name: host.name,
          title: host.title || '',
          pronouns: host.pronouns || '',
          description: host.description,
          personality: host.personality,
          speechStyle: host.speechStyle,
          backstory: host.backstory,
          notes: host.notes,
          appearance: host.appearance || '',
          avatar: host.avatar || ''
        },
        0
      )
      data.roster.forEach((slot, i) => {
        const c = cards[i]!
        insertSeat(
          id,
          {
            ...slot,
            id: randomUUID(),
            kind: 'ai',
            role: 'ai',
            name: c.name,
            title: c.title || c.tagline || '',
            pronouns: c.pronouns || '',
            appearance: c.appearance || '',
            avatar: c.avatar || ''
          },
          i + 1,
          undefined,
          c
        )
      })
      if (data.cover) sql.prepare('UPDATE lobbies SET cover=? WHERE id=?').run(data.cover, id)
      sql.exec('COMMIT')
    } catch (e) {
      sql.exec('ROLLBACK')
      throw e
    }
    res.status(201).json({ code })
  })
  app.patch('/api/lobbies/:code', (req, res) => {
    if (!owner(req)) return fail(res, 'invalid', 403)
    const room = lobby(req.params.code.toUpperCase())
    if (!room) return fail(res, 'missingLobby', 404)
    if (room.status !== 'active') return fail(res, 'closedLobby', 409)
    const parsed = edit.safeParse(req.body)
    if (!parsed.success) return fail(res)
    const data = parsed.data,
      id = room.id,
      cast = members(id),
      ais = cast.filter((p) => p.kind === 'ai')
    const h = hubs.get(id) ?? hub()
    const capacity = data.maxParticipants ?? room.maxParticipants
    const roster = data.aiMembers
    if (capacity < cast.length - ais.length + (roster?.length ?? ais.length)) return fail(res, 'smallLobby', 409)
    if (data.cover) db.cover(data.cover)
    const cards = db.snapshot().state.characters
    const ids = new Set<string>(),
      characters = new Set<string>()
    const prepared: { seat: Seat; card: Character }[] = []
    for (const change of roster ?? []) {
      const old = ais.find((a) => a.id === change.id)
      const checked = slot.safeParse({ ...old, ...change })
      if (!checked.success) return fail(res)
      const spec = { ...change, ...checked.data }
      if ((spec.id && (!old || ids.has(spec.id))) || characters.has(spec.characterId)) return fail(res)
      const same = old?.characterId === spec.characterId
      const card: Character | undefined = same
        ? JSON.parse(String(sql.prepare('SELECT card FROM lobby_members WHERE id=?').get(old!.id)!.card))
        : cards.find((c) => c.id === spec.characterId)
      if (!card) return fail(res)
      const seat: Seat = {
        ...spec,
        roomId: old?.roomId,
        id: old?.id ?? randomUUID(),
        kind: 'ai',
        role: 'ai',
        name: card.name,
        title: card.title || card.tagline || '',
        avatar: card.avatar || '',
        pronouns: card.pronouns || '',
        appearance: card.appearance || '',
        note: spec.directorNote ?? spec.note
      }
      if (old && old.id === h.scenes.get(old.roomId!)?.live?.memberId && !same) return fail(res, 'busy', 409)
      ids.add(seat.id)
      characters.add(card.id)
      prepared.push({ seat, card })
    }
    if (roster && [...h.scenes.values()].some((d) => d.live && !ids.has(d.live.memberId))) return fail(res, 'busy', 409)
    const mode = data.turnMode ?? room.turnMode
    sql.exec('BEGIN IMMEDIATE')
    try {
      sql
        .prepare(
          'UPDATE lobbies SET title=?,scenario=?,maxParticipants=?,turnMode=?,autoReply=?,cover=?,temperature=? WHERE id=?'
        )
        .run(
          data.title ?? room.title,
          data.scenario ?? room.scenario,
          capacity,
          mode,
          +(mode === 'queue' && room.autoReply),
          data.cover === undefined ? (room.cover ?? null) : data.cover,
          data.temperature ?? room.temperature!,
          id
        )
      if (roster) {
        sql.prepare("DELETE FROM lobby_members WHERE lobbyId=? AND kind='ai'").run(id)
        // Keep human identities and tokens intact when the AI count changes.
        sql.prepare("UPDATE lobby_members SET seatOrder=-seatOrder WHERE lobbyId=? AND role='guest'").run(id)
        prepared.forEach(({ seat, card }, i) => insertSeat(id, seat, i + 1, undefined, card))
        reconcile(id)
        cast
          .filter((p) => p.role === 'guest')
          .forEach((p, i) =>
            sql.prepare('UPDATE lobby_members SET seatOrder=? WHERE id=?').run(prepared.length + i + 1, p.id)
          )
      }
      sql.exec('COMMIT')
    } catch (e) {
      sql.exec('ROLLBACK')
      throw e
    }
    for (const d of h.scenes.values()) {
      if (mode === 'manual') d.queue.length = 0
      else if (roster) d.queue = d.queue.filter((id) => ids.has(id))
    }
    sync(id, h, 'change')
    res.json({ code: room.code })
  })
  function media(id: string, file: string) {
    return sql.prepare('SELECT bytes,memberId FROM lobby_media WHERE lobbyId=? AND file=?').get(id, file)
  }
  app.delete('/api/lobbies/:code', (req, res) => {
    if (!owner(req)) return fail(res, 'invalid', 403)
    const room = lobby(req.params.code.toUpperCase())
    if (!room) return fail(res, 'missingLobby', 404)
    const { id } = room
    sql.exec('BEGIN IMMEDIATE')
    try {
      sql.prepare('DELETE FROM lobby_messages WHERE lobbyId=?').run(id)
      sql.prepare('DELETE FROM lobby_members WHERE lobbyId=?').run(id)
      sql.prepare('DELETE FROM lobbies WHERE id=?').run(id)
      sql.exec('COMMIT')
    } catch (e) {
      sql.exec('ROLLBACK')
      throw e
    }
    const h = hubs.get(id)
    if (h) {
      h.deleted = true
      for (const d of h.scenes.values()) {
        d.queue.length = 0
        d.controller?.abort()
      }
      for (const timer of [...h.typing.values(), ...h.polling.values()]) clearTimeout(timer)
      broadcast(h, 'lobby_deleted', true)
      for (const client of h.clients.keys()) client.end()
      hubs.delete(id)
    }
    res.json(true)
  })
  app.patch('/api/lobbies/:code/members/:memberId', (req, res) => {
    const room = lobby(req.params.code.toUpperCase())
    if (!room) return fail(res, 'missingLobby', 404)
    const me = currentMemberId(req, room),
      isHost = me === room.hostMemberId
    if (!me || (!isHost && me !== req.params.memberId)) return fail(res, 'invalid', 403)
    if (room.status !== 'active') return fail(res, 'closedLobby', 409)
    const cast = members(room.id)
    const seat = cast.find((p) => p.id === req.params.memberId && p.kind === 'human')
    if (!seat) return fail(res, 'invalid', 403)
    const changes = profilePatch.parse(req.body)
    if (!Object.keys(changes).length) return fail(res)
    const next = { ...seat, ...changes }
    if (cast.some((p) => p.id !== seat.id && p.name.toLowerCase() === next.name.toLowerCase()))
      return fail(res, 'takenName', 409)
    // A guest may keep a custom portrait assigned by the host, never nominate a private media path.
    if (
      next.avatar !== seat.avatar &&
      !avatar.safeParse(next.avatar).success &&
      !(isHost && db.snapshot().state.personas.some((p) => p.avatar === next.avatar))
    )
      return fail(res, 'invalid', 403)
    sql
      .prepare(
        "UPDATE lobby_members SET name=?,title=?,pronouns=?,appearance=?,avatar=?,description=?,personality=?,speechStyle=?,backstory=?,notes=? WHERE lobbyId=? AND id=? AND kind='human'"
      )
      .run(
        next.name,
        next.title,
        next.pronouns,
        next.appearance,
        next.avatar,
        next.description ?? '',
        next.personality ?? '',
        next.speechStyle ?? '',
        next.backstory ?? '',
        next.notes ?? '',
        room.id,
        seat.id
      )
    sync(room.id, hubs.get(room.id) ?? hub(), 'change')
    res.json(true)
  })
  app.patch('/api/lobbies/:code/messages/:msgId', (req, res) => {
    const isOwner = owner(req)
    if (!isOwner && req.body?.thought !== undefined) return fail(res, 'invalid', 403)
    const room = lobby(req.params.code.toUpperCase())
    if (!room) return fail(res, 'missingLobby', 404)
    const me = currentMemberId(req, room)
    const roomId = members(room.id).find((p) => p.id === me)?.roomId
    if (!me || !roomId) return fail(res, 'invalid', 403)
    if (room.status !== 'active') return fail(res, 'closedLobby', 409)
    const { text, thought } = z
      .object({ text: message.optional(), thought: z.string().max(65536).optional() })
      .parse(req.body)
    if (text === undefined && thought === undefined) return fail(res)
    const row = sql
      .prepare(
        'SELECT memberId,senderKind,thought,systemKind,rolls FROM lobby_messages WHERE lobbyId=? AND id=? AND roomId=?'
      )
      .get(room.id, req.params.msgId, roomId)
    if (!row || row.systemKind || (!isOwner && row.memberId !== me) || (row.senderKind !== 'ai' && row.rolls !== '[]'))
      return fail(res, 'invalid', 403)
    if (thought !== undefined && (row.senderKind !== 'ai' || !row.thought)) return fail(res)
    sql
      .prepare('UPDATE lobby_messages SET text=coalesce(?,text),thought=coalesce(?,thought),editedAt=? WHERE id=?')
      .run(text ?? null, thought ?? null, Date.now(), req.params.msgId)
    sync(room.id, hubs.get(room.id) ?? hub(), 'change', roomId)
    res.json(true)
  })
  app.all(['/api/lobbies/:code/:op', '/api/lobbies/:code/:op/:file'], async (req, res) => {
    // Joined polling clients must survive invite rotation. Only authenticated snapshots accept a stable room ID.
    const { code, op } = req.params as Record<string, string>
    const room = op === 'snapshot' && code.length > 6 ? lobby(code, true) : lobby(code.toUpperCase())
    if (!room) return fail(res, 'missingLobby', 404)
    const { id } = room,
      cast = members(id),
      cookieName = 'lk_' + id
    const me = currentMemberId(req, room)
    const isHost = me === room.hostMemberId
    const get = req.method === 'GET'
    if (get && op === 'gate')
      return res.json({
        title: room.title,
        seats: cast.length,
        maxParticipants: room.maxParticipants,
        cover: room.cover,
        banner:
          room.cover && req.query.cover !== room.cover
            ? 'data:image/webp;base64,' + db.cover(room.cover, true).toString('base64')
            : undefined,
        locked: room.locked,
        status: room.status,
        full: cast.length >= room.maxParticipants,
        host: isHost,
        me
      })
    if (!get && req.method !== 'POST') return fail(res)
    if (req.params.file) {
      if (!me) return fail(res, 'invalid', 403)
      if (!get || op !== 'media') return fail(res)
      const image = media(id, String(req.params.file))
      const rid = cast.find((p) => p.id === me)!.roomId!
      if (
        !image ||
        (image.memberId !== me &&
          !sql
            .prepare('SELECT 1 FROM lobby_messages m,json_each(m.images) i WHERE m.roomId=? AND i.value=?')
            .get(rid, String(req.params.file)))
      )
        return fail(res, 'invalid', 403)
      return res.type('webp').send(Buffer.from(image.bytes as Uint8Array))
    }
    if (!get && op === 'restore') {
      if (!isHost) return fail(res, 'invalid', 403)
      sql.prepare("UPDATE lobbies SET status='active' WHERE id=?").run(id)
      sync(id, hubs.get(id) ?? hub(), 'change')
      return res.json(true)
    }
    if (!get && room.status !== 'active') return fail(res, 'closedLobby', 409)
    if (!get && op === 'join') {
      if (me) return res.json({ me })
      if (room.locked) return fail(res, 'lockedLobby', 409)
      if (cast.length >= room.maxParticipants) return fail(res, 'fullLobby', 409)
      const p = profile.parse(req.body)
      if (cast.some((x) => x.name.toLowerCase() === p.name.toLowerCase())) return fail(res, 'takenName', 409)
      const key = randomBytes(32).toString('hex'),
        memberId = randomUUID()
      const order = Number(sql.prepare('SELECT max(seatOrder) AS n FROM lobby_members WHERE lobbyId=?').get(id)!.n) + 1
      insertSeat(id, { ...p, id: memberId, role: 'guest', kind: 'human' }, order, key)
      res.cookie(cookieName, key, { httpOnly: true, sameSite: 'strict', path: '/api/lobbies', maxAge: 30 * 86400000 })
      reconcile(id)
      const active = hubs.get(id)
      if (active) sync(id, active, 'join')
      return res.status(201).json({ me: memberId })
    }
    if (!me) return fail(res, 'invalid', 403)
    if (!get && op === 'upload') {
      const bytes = await chatImage(req.body)
      const file = randomBytes(16).toString('hex') + '.webp'
      // Only keep abandoned previews for a day. Posted images live with their messages.
      sql
        .prepare(
          `DELETE FROM lobby_media WHERE lobbyId=? AND createdAt<? AND NOT EXISTS (
        SELECT 1 FROM lobby_messages m,json_each(m.images) i WHERE m.lobbyId=lobby_media.lobbyId AND i.value=lobby_media.file
      )`
        )
        .run(id, Date.now() - 86400000)
      const inserted = sql
        .prepare(
          `INSERT INTO lobby_media SELECT ?,l.id,m.id,?,? FROM lobbies l JOIN lobby_members m ON l.id=m.lobbyId
       WHERE l.id=? AND l.status='active' AND m.id=?`
        )
        .run(file, bytes, Date.now(), id, me)
      if (!inserted.changes) return fail(res, 'invalid', 403)
      return res.json({ file })
    }
    if (get && op === 'cover') {
      if (!room.cover) return fail(res, 'invalid', 404)
      return res.type('webp').send(db.cover(room.cover))
    }
    if (get && op === 'portrait') {
      const path = '/media/' + String(req.query.file)
      if (
        !cast.some((p) => p.avatar === path) &&
        !sql.prepare('SELECT 1 FROM lobby_messages WHERE lobbyId=? AND senderAvatar=?').get(id, path)
      )
        return fail(res, 'invalid', 403)
      return res.type('png').send(db.image(path))
    }
    const h = hubs.get(id) ?? hub()
    const actor = cast.find((p) => p.id === me)!
    const roomId = actor.roomId!
    h.locations.set(me, roomId)
    const d = scene(h, roomId)
    if (get && op === 'snapshot') {
      hubs.set(id, h)
      const timer = h.polling.get(me)
      clearTimeout(timer)
      h.polling.set(
        me,
        setTimeout(() => {
          h.polling.delete(me)
          typing(h, me, false)
          announce(h, 'presence')
          release(id, h)
        }, 6500).unref()
      )
      if (!timer) announce(h, 'presence')
      return res.json(snapshot(id, h, roomId))
    }
    if (get && op === 'events') {
      hubs.set(id, h)
      req.setTimeout(0)
      res.setTimeout(0)
      res
        .set({
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'X-Accel-Buffering': 'no'
        })
        .flushHeaders()
      h.clients.set(res, me)
      // Every connection gets authoritative state, including partial text, regardless of Last-Event-ID.
      send(res, ++h.sequence, 'snapshot', snapshot(id, h, roomId))
      announce(h, 'presence')
      const timer = setInterval(() => res.write(': keepalive\n\n'), 20000)
      res.on('close', () => {
        clearInterval(timer)
        h.clients.delete(res)
        if (![...h.clients.values()].includes(me)) typing(h, me, false)
        announce(h, 'presence')
        release(id, h)
      })
      return
    }
    if (!get && req.body?.roomId && req.body.roomId !== roomId) return fail(res, 'invalid', 409)
    if (!get && op === 'roll') {
      const result = roll(rollSpec.parse(req.body))
      insertMessage(id, { ...newMessage(actor), rolls: [result] })
      sync(id, h, 'message', roomId)
      return res.status(201).json(result)
    }
    if (get || op !== 'action') return fail(res)
    if (req.body?.type === 'edit' && req.body.thought !== undefined) return fail(res, 'invalid', 403)
    const a = action.parse(req.body),
      ais = cast.filter((p) => p.kind === 'ai' && p.roomId === roomId)
    if (a.type === 'typing') {
      if (h.clients.size || h.polling.size) typing(h, me, a.active)
    } else if (a.type === 'message') {
      if (!a.text && !a.images.length) return fail(res)
      if (a.images.some((file) => media(id, file)?.memberId !== me)) return fail(res, 'invalid', 403)
      typing(h, me, false)
      insertMessage(id, {
        ...newMessage(
          cast.find((p) => p.id === me)!,
          a.text
        ),
        images: a.images
      })
      sync(id, h, 'message', roomId)
      if (ais.length && room.autoReply && room.turnMode === 'queue' && d.queue.length < 20) {
        d.queue.push(ais[d.next++ % ais.length].id)
        hubs.set(id, h)
        broadcast(h, 'queue', d.queue, roomId)
        void run(id, h, roomId)
      }
    } else if (a.type === 'edit' || a.type === 'delete') {
      const row = sql
        .prepare('SELECT memberId,images,systemKind,rolls FROM lobby_messages WHERE lobbyId=? AND id=? AND roomId=?')
        .get(id, a.id, roomId)
      if (!row || row.systemKind || (a.type === 'edit' && row.rolls !== '[]') || (!isHost && row.memberId !== me))
        return fail(res, 'invalid', 403)
      if (a.type === 'edit')
        sql.prepare('UPDATE lobby_messages SET text=?,editedAt=? WHERE id=?').run(a.text, Date.now(), a.id)
      else {
        sql.prepare('DELETE FROM lobby_messages WHERE id=?').run(a.id)
        for (const file of JSON.parse(String(row.images))) {
          sql
            .prepare(
              `DELETE FROM lobby_media WHERE lobbyId=? AND file=? AND NOT EXISTS (
            SELECT 1 FROM lobby_messages m,json_each(m.images) i WHERE m.lobbyId=? AND i.value=?
          )`
            )
            .run(id, file, id, file)
        }
      }
      sync(id, h, 'change', roomId)
    } else if (a.type === 'leave' || a.type === 'kick') {
      const target = a.type === 'leave' ? me : a.id
      if ((a.type === 'kick' && !isHost) || !cast.some((p) => p.id === target && p.role === 'guest'))
        return fail(res, 'invalid', 403)
      sql.prepare('DELETE FROM lobby_members WHERE id=?').run(target)
      reconcile(id)
      for (const [client, user] of h.clients)
        if (user === target) {
          send(client, ++h.sequence, 'removed', true)
          h.clients.delete(client)
          client.end()
        }
      clearTimeout(h.polling.get(target))
      h.polling.delete(target)
      typing(h, target, false)
      sync(id, h, 'leave')
      release(id, h)
    } else {
      if (!isHost) return fail(res, 'invalid', 403)
      if (a.type === 'speak') {
        if (!ais.some((p) => p.id === a.id)) return fail(res)
        if ((room.turnMode === 'manual' && d.controller) || d.queue.length >= 20) return fail(res, 'busy', 409)
        d.queue.push(a.id)
        hubs.set(id, h)
        broadcast(h, 'queue', d.queue, roomId)
        void run(id, h, roomId)
      } else {
        if (a.type === 'stop' || a.type === 'archive') {
          for (const current of a.type === 'archive' ? h.scenes.values() : [d]) {
            current.queue.length = 0
            current.controller?.abort()
          }
        }
        if (a.type === 'lock') sql.prepare('UPDATE lobbies SET locked=? WHERE id=?').run(+a.locked, id)
        if (a.type === 'rotate') sql.prepare('UPDATE lobbies SET code=? WHERE id=?').run(nextCode(), id)
        if (a.type === 'archive') sql.prepare("UPDATE lobbies SET status='archived' WHERE id=?").run(id)
        if (a.type === 'director') {
          if (a.turnMode === 'manual') for (const current of h.scenes.values()) current.queue.length = 0
          sql
            .prepare('UPDATE lobbies SET turnMode=?,autoReply=? WHERE id=?')
            .run(a.turnMode, +(a.turnMode === 'queue' && a.autoReply), id)
        }
        sync(id, h, 'change')
      }
    }
    res.json(true)
  })
}
