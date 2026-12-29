import type { Express, Request, Response } from 'express'
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { efforts, providers } from '../src/domain/capabilities.ts'
import { groupPrompt, type Lobby, type Seat, type GroupMessage, type Room } from '../src/domain/groupPrompt.ts'
import type { Character, Chat } from '../src/domain/state.ts'
import { chatImage, type Storage } from './storage.ts'
import { cookie } from './access.ts'
import { generate } from './providers.ts'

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
function hub() {
  return {
    polling: new Map<string, NodeJS.Timeout>(),
    clients: new Map<Response, string>(),
    typing: new Map<string, NodeJS.Timeout>(),
    queue: [] as string[],
    live: undefined as GroupMessage | undefined,
    controller: undefined as AbortController | undefined,
    deleted: false,
    sequence: 0,
    next: 0
  }
}
type Hub = ReturnType<typeof hub>
function send(res: Response, id: number, event: string, data: unknown) {
  if (!res.destroyed && !res.writableEnded)
    res.write('id: ' + id + '\nevent: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n')
}
function broadcast(h: Hub, event: string, data: unknown) {
  h.sequence++
  for (const res of h.clients.keys()) send(res, h.sequence, event, data)
}
function presence(h: Hub) {
  return { online: [...new Set([...h.clients.values(), ...h.polling.keys()])], typing: [...h.typing.keys()] }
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
  if (!!last !== active) broadcast(h, 'typing', presence(h))
}
function newMessage(p: Seat, text = ''): GroupMessage {
  return {
    id: randomUUID(),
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
        `SELECT id,kind,role,name,title,pronouns,appearance,avatar,characterId,provider,model,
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
  function snapshot(id: string, h: Hub): Room {
    const row = sql.prepare('SELECT * FROM lobbies WHERE id=?').get(id)!
    const messages = sql
      .prepare('SELECT * FROM lobby_messages WHERE lobbyId=? ORDER BY createdAt,rowid')
      .all(id)
      .map((row) => ({ ...row, images: JSON.parse(String(row.images)), reasoningHidden: !!row.reasoningHidden }))
    return {
      ...row,
      locked: !!row.locked,
      autoReply: !!row.autoReply,
      members: members(id),
      messages,
      ...presence(h),
      queue: h.queue,
      live: h.live
    } as unknown as Room
  }
  function sync(id: string, h: Hub, event: string) {
    sql.prepare('UPDATE lobbies SET updatedAt=? WHERE id=?').run(Date.now(), id)
    broadcast(h, event, snapshot(id, h))
  }
  function insertSeat(id: string, p: Seat, order: number, token?: string, card?: Character) {
    sql
      .prepare(
        `INSERT INTO lobby_members (id,lobbyId,kind,role,name,title,pronouns,appearance,avatar,characterId,provider,model,thinkingMode,budget,note,card,tokenHash,seatOrder,joinedAt,description,personality,speechStyle,backstory,notes)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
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
        p.notes ?? ''
      )
  }
  function insertMessage(id: string, m: GroupMessage) {
    sql
      .prepare('INSERT INTO lobby_messages VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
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
        JSON.stringify(m.images ?? [])
      )
  }
  function release(id: string, h: Hub) {
    if (!h.clients.size && !h.polling.size && !h.controller && !h.typing.size && hubs.get(id) === h) hubs.delete(id)
  }
  async function run(id: string, h: Hub) {
    if (h.controller) return
    while (h.queue.length) {
      const room = snapshot(id, h),
        speaker = h.queue.shift()
      const ai = room.members.find((p) => p.id === speaker && p.kind === 'ai')
      if (!ai || room.status === 'archived') break
      const ac = (h.controller = new AbortController())
      const live = (h.live = newMessage(ai))
      broadcast(h, 'start', { live, queue: h.queue })
      try {
        const card = JSON.parse(
          String(sql.prepare('SELECT card FROM lobby_members WHERE id=?').get(ai.id)!.card)
        ) as Character
        const chat: Chat = {
          id,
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
        await generate(
          db,
          db.snapshot().state,
          chat,
          ac.signal,
          (type, data) => {
            if (ac.signal.aborted) return
            if (type === 'meta' && data.code === 'reasoning_forced_hidden') live.reasoningHidden = true
            if (type === 'delta' || type === 'thought_delta') {
              const field = type === 'delta' ? 'text' : 'thought'
              live[field] += data
              broadcast(h, type === 'delta' ? 'delta' : 'thought', data)
            }
          },
          (s, c, m) => groupPrompt(s, c, m, room, ai, card),
          (file) => Buffer.from(media(id, file)!.bytes as Uint8Array)
        )
        if (!ac.signal.aborted && (live.text || live.thought)) insertMessage(id, live)
      } catch (e) {
        if (!ac.signal.aborted) {
          const code = e instanceof Error ? e.message : ''
          broadcast(
            h,
            'issue',
            ['noVision', 'needKey', 'needHelper', 'overflow', 'ollamaOffline'].includes(code) ? code : 'providerError'
          )
          h.queue.length = 0
        }
      } finally {
        h.controller = undefined
        h.live = undefined
        if (!h.deleted) sync(id, h, 'done')
      }
    }
    release(id, h)
  }
  app.get('/api/lobbies', (req, res) => {
    if (!owner(req)) return fail(res, 'invalid', 403)
    res.json(
      sql
        .prepare(
          `SELECT l.*,count(m.id) AS seats,(SELECT count(*) FROM lobby_messages WHERE lobbyId=l.id) AS messageCount FROM lobbies l JOIN lobby_members m ON l.id=m.lobbyId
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
      if (old && old.id === h.live?.memberId && !same) return fail(res, 'busy', 409)
      ids.add(seat.id)
      characters.add(card.id)
      prepared.push({ seat, card })
    }
    if (roster && h.live && !ids.has(h.live.memberId)) return fail(res, 'busy', 409)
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
    if (mode === 'manual') h.queue.length = 0
    else if (roster) h.queue = h.queue.filter((id) => ids.has(id))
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
      h.queue.length = 0
      h.controller?.abort()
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
      if (!image) return fail(res, 'invalid', 403)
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
    if (get && op === 'snapshot') {
      hubs.set(id, h)
      const timer = h.polling.get(me)
      clearTimeout(timer)
      h.polling.set(
        me,
        setTimeout(() => {
          h.polling.delete(me)
          typing(h, me, false)
          broadcast(h, 'presence', presence(h))
          release(id, h)
        }, 6500).unref()
      )
      if (!timer) broadcast(h, 'presence', presence(h))
      return res.json(snapshot(id, h))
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
      send(res, ++h.sequence, 'snapshot', snapshot(id, h))
      broadcast(h, 'presence', presence(h))
      const timer = setInterval(() => res.write(': keepalive\n\n'), 20000)
      res.on('close', () => {
        clearInterval(timer)
        h.clients.delete(res)
        if (![...h.clients.values()].includes(me)) typing(h, me, false)
        broadcast(h, 'presence', presence(h))
        release(id, h)
      })
      return
    }
    if (get || op !== 'action') return fail(res)
    const a = action.parse(req.body),
      ais = cast.filter((p) => p.kind === 'ai')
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
      sync(id, h, 'message')
      if (room.autoReply && room.turnMode === 'queue' && h.queue.length < 20) {
        h.queue.push(ais[h.next++ % ais.length].id)
        hubs.set(id, h)
        broadcast(h, 'queue', h.queue)
        void run(id, h)
      }
    } else if (a.type === 'edit' || a.type === 'delete') {
      const row = sql.prepare('SELECT memberId,images FROM lobby_messages WHERE lobbyId=? AND id=?').get(id, a.id)
      if (!row || (!isHost && row.memberId !== me)) return fail(res, 'invalid', 403)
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
      sync(id, h, 'change')
    } else if (a.type === 'leave' || a.type === 'kick') {
      const target = a.type === 'leave' ? me : a.id
      if ((a.type === 'kick' && !isHost) || !cast.some((p) => p.id === target && p.role === 'guest'))
        return fail(res, 'invalid', 403)
      sql.prepare('DELETE FROM lobby_members WHERE id=?').run(target)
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
        if ((room.turnMode === 'manual' && h.controller) || h.queue.length >= 20) return fail(res, 'busy', 409)
        h.queue.push(a.id)
        hubs.set(id, h)
        broadcast(h, 'queue', h.queue)
        void run(id, h)
      } else {
        if (a.type === 'stop' || a.type === 'archive') {
          h.queue.length = 0
          h.controller?.abort()
        }
        if (a.type === 'lock') sql.prepare('UPDATE lobbies SET locked=? WHERE id=?').run(+a.locked, id)
        if (a.type === 'rotate') sql.prepare('UPDATE lobbies SET code=? WHERE id=?').run(nextCode(), id)
        if (a.type === 'archive') sql.prepare("UPDATE lobbies SET status='archived' WHERE id=?").run(id)
        if (a.type === 'director') {
          if (a.turnMode === 'manual') h.queue.length = 0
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
