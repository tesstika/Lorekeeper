import { it, expect, afterEach, vi } from 'vitest'
import { globSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { Storage } from '../server/storage'
import { appFor, lanAddress } from '../server/main'
import { starter } from '../server/seed'
import { ollamaModel } from '../src/domain/capabilities'
import type { Room } from '../src/domain/groupPrompt'

const cleanup: (() => void)[] = []
afterEach(() => {
  vi.unstubAllGlobals()
  while (cleanup.length) cleanup.pop()!()
})
const roster = [
  { characterId: 'vesper', provider: 'OpenRouter', model: starter.id, thinkingMode: 'high' },
  { characterId: 'rowan', provider: 'Ollama', model: 'qwen3:8b', thinkingMode: 'on' }
]
const config = { title: 'Observatory', scenario: 'At the gate', personaId: 'mira', roster }
const session = (r: Response) => r.headers.get('set-cookie')!.split(';')[0]
async function boot(maxParticipants = 4, extraPersona = false) {
  const dir = mkdtempSync(join(tmpdir(), 'lk-lobby-'))
  const db = new Storage(dir),
    server = appFor(db, 'private-test').listen(0, '127.0.0.1')
  await once(server, 'listening')
  db.setKey('OpenRouter', 'secret-key')
  if (extraPersona) {
    const original = db.snapshot()
    original.state.personas.push({
      id: 'private',
      name: 'Private persona',
      description: 'Unshared history',
      notes: 'Unshared notes'
    })
    db.save(original.state, original.revision)
  }
  db.put('Ollama', [ollamaModel('qwen3:8b', { capabilities: ['thinking'] })])
  const base = 'http://127.0.0.1:' + (server.address() as { port: number }).port + '/api/'
  const native = fetch
  const request = (path: string, cookie = '', data?: object, headers = {}, method?: string) =>
    native(base + path, {
      method: method ?? (data ? 'POST' : 'GET'),
      headers: { cookie, 'X-Lorekeeper': '1', 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(6000)
    })
  cleanup.push(() => {
    server.closeAllConnections()
    server.close()
    db.db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const owner = session(await request('owner', '', { secret: 'private-test' }))
  const create = async (data: object = config) => (await (await request('lobbies', owner, data)).json()).code as string
  const code = await create({ ...config, maxParticipants }),
    prefix = 'lobbies/' + code + '/'
  const joinGuest = (name = 'Alex') => request(prefix + 'join', '', { name })
  const act = (body: object, token = owner) => request(prefix + 'action', token, body)
  async function events(token = owner, last = '') {
    const r = await request(prefix + 'events', token, undefined, { 'Last-Event-ID': last })
    expect(r.headers.get('content-type')).toBe('text/event-stream; charset=utf-8')
    expect(r.headers.get('cache-control')).toBe('no-cache, no-transform')
    expect(r.headers.get('x-accel-buffering')).toBe('no')
    const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader()
    let pending = ''
    return async (event: string) => {
      while (true) {
        while (!pending.includes('\n\n')) {
          const { value, done } = await reader.read()
          if (done) throw Error('Missing ' + event)
          pending += value
        }
        const i = pending.indexOf('\n\n'),
          frame = pending.slice(0, i)
        pending = pending.slice(i + 2)
        if (!frame.includes('event: ' + event + '\n')) continue
        expect(frame).toMatch(/^id: \d+/)
        expect(frame).not.toMatch(/secret-key|tokenHash|The Starless Atlas|template|Unshared history|Unshared notes/)
        return JSON.parse(frame.split('data: ')[1])
      }
    }
  }
  const patch = (data: object, cookie = owner) => request('lobbies/' + code, cookie, data, {}, 'PATCH')
  return { db, dir, request, owner, create, code, prefix, joinGuest, act, events, patch, base }
}
it('prefers real LAN adapters and skips reserved, link-local, VPN and TUN addresses', () => {
  const rows = (...ips: string[]) =>
    ips.map((address) => ({ address, internal: false, family: 'IPv4' as const, netmask: '', mac: '', cidr: null }))
  const fake = { Ethernet: rows('198.18.0.1', '198.19.255.1', '169.254.1.1', '100.64.1.1'), tun0: rows('192.168.3.4') }
  expect(lanAddress(fake)).toBe('127.0.0.1')
  expect(lanAddress({ ...fake, wifi: rows('10.5.0.2', '192.168.1.70') })).toBe('192.168.1.70')
  expect(lanAddress({ ...fake, wifi: rows('172.16.8.8') })).toBe('172.16.8.8')
})
it('upgrades a populated Round 4 lobby without changing membership, sessions or messages', async () => {
  const { db, dir, joinGuest, act } = await boot()
  const token = session(await joinGuest())
  await act({ type: 'message', text: 'Keep the lantern lit' }, token)
  const fields = ['description', 'personality', 'speechStyle', 'backstory', 'notes']
  for (const field of fields) db.db.exec('ALTER TABLE lobby_members DROP COLUMN ' + field)
  const before = db.db.prepare('SELECT * FROM lobby_members ORDER BY seatOrder').all()
  const messages = db.db.prepare('SELECT * FROM lobby_messages').all()
  expect(before).toHaveLength(4)
  expect(messages).toHaveLength(1)
  for (let pass = 0; pass < 2; pass++) {
    const upgraded = new Storage(dir)
    try {
      const cast = upgraded.db.prepare('SELECT * FROM lobby_members ORDER BY seatOrder').all()
      expect(cast).toEqual(
        before.map((p) => ({ ...p, description: '', personality: '', speechStyle: '', backstory: '', notes: '' }))
      )
      expect(upgraded.db.prepare('SELECT * FROM lobby_messages').all()).toEqual(messages)
    } finally {
      upgraded.db.close()
    }
  }
})
it('shares only selected rich profiles and persists join and edit fields in the cast and AI prompt', async () => {
  const { db, events, request, act, prefix } = await boot(4, true)
  const host = await events()
  const room: Room = await host('snapshot')
  const mira = db.snapshot().state.personas[0]
  expect(room.members[0]).toMatchObject({
    description: mira.description,
    personality: mira.personality,
    speechStyle: mira.speechStyle,
    notes: mira.notes,
    backstory: mira.backstory
  })
  const lore = {
    description: 'A ferryman',
    personality: 'Calm',
    speechStyle: 'Whispers',
    backstory: 'From the islands',
    notes: 'Find the beacon'
  }
  const token = session(await request(prefix + 'join', '', { name: 'Rae', ...lore }))
  const join = await host('join')
  expect(join.members[3]).toMatchObject(lore)
  const guest = await events(token)
  const id = (await guest('snapshot')).members[3].id
  const changes = {
    description: 'A navigator',
    personality: 'Restless',
    speechStyle: 'Short phrases',
    backstory: 'Born at sea',
    notes: 'Follow the stars'
  }
  const edit = (data: object) => request(prefix + 'members/' + id, token, data, {}, 'PATCH')
  expect((await edit({ notes: 'x'.repeat(4001) })).status).toBe(400)
  expect((await edit(changes)).ok).toBe(true)
  for (const read of [host, guest]) expect((await read('change')).members[3]).toMatchObject(changes)
  expect(db.db.prepare('SELECT * FROM lobby_members WHERE id=?').get(id)).toMatchObject(changes)
  let system = ''
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    system = JSON.parse(String(init.body)).messages[0].content
    return new Response('{"message":{"content":"Hello"}}\n')
  })
  await act({ type: 'speak', id: room.members[1].id })
  await host('done')
  for (const value of Object.values(changes)) expect(system).toContain(value)
  expect(system).not.toMatch(/A ferryman|Unshared history|Unshared notes/)
})
it('bounds guest context, rich persona and sampling without inheriting owner data', async () => {
  const { request, db } = await boot()
  const preset = {
    name: 'Ink',
    temperature: 0.68,
    topP: 0.92,
    minP: 0.06,
    topK: 35,
    frequency: -0.2,
    presence: 0.1,
    repeat: 1.13,
    maxTokens: 512,
    instructions: 'Use moody imagery.'
  }
  const persona = {
    name: 'Rae',
    title: 'Pilot',
    pronouns: 'she/her',
    description: 'Chart maker',
    appearance: 'Green coat',
    personality: 'Cheerful',
    speechStyle: 'Clipped',
    notes: 'A hidden pearl',
    backstory: 'Found on an island'
  }
  const input = {
    characterId: 'vesper',
    provider: 'Ollama',
    model: 'qwen3:8b',
    preset,
    persona,
    contextBudget: 2048,
    messages: [
      { role: 'user', text: 'Old turn ' + 'x'.repeat(11000) },
      { role: 'user', text: 'Hello again' }
    ]
  }
  const send = (extra: object = {}) => request('guest/generate', '', { ...input, ...extra })
  for (const invalid of [
    { contextBudget: -1 },
    { preset: { ...preset, minP: 1.2 } },
    { preset: { ...preset, topK: 0.5 } },
    { persona: { ...persona, avatar: '/media/private.png' } }
  ])
    expect((await send(invalid)).status).toBe(400)
  let payload: any
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    payload = JSON.parse(String(init.body))
    return new Response('{"message":{"content":"Hello"}}\n')
  })
  const before = db.snapshot()
  expect(await (await send()).text()).toContain('Hello')
  expect(payload.options).toMatchObject({
    num_ctx: 2048,
    num_predict: 512,
    temperature: 0.68,
    top_p: 0.92,
    min_p: 0.06,
    top_k: 35,
    frequency_penalty: -0.2,
    presence_penalty: 0.1,
    repeat_penalty: 1.13
  })
  for (const value of [...Object.values(persona), preset.instructions])
    expect(payload.messages[0].content).toContain(value)
  expect(payload.messages.at(-1).content).toBe('Hello again')
  expect(JSON.stringify(payload)).not.toMatch(/Old turn|secret-key|Unshared|astrolabe|The Starless Atlas/)
  expect(db.snapshot()).toEqual(before)
  db.put('OpenRouter', [{ ...starter, supportedParameters: ['top_k', 'min_p', 'repetition_penalty'] }])
  await (await send({ provider: 'OpenRouter', model: starter.id, contextBudget: 8192 })).text()
  expect(payload).toMatchObject({
    temperature: 0.68,
    max_tokens: 512,
    top_k: 35,
    min_p: 0.06,
    repetition_penalty: 1.13
  })
  expect(payload.messages[1].content).toContain('Old turn')
})
it('broadcasts human persona edits to both viewers and uses the new identity in the next AI turn', async () => {
  const { owner, db, request, events, prefix, joinGuest, act } = await boot()
  const token = session(await joinGuest())
  const host = await events(),
    guest = await events(token)
  const room: Room = await host('snapshot')
  await guest('snapshot')
  const [mira, ai, , alex] = room.members
  const edit = (id: string, data: object, cookie: string) =>
    request(prefix + 'members/' + id, cookie, data, {}, 'PATCH')
  const update = {
    name: 'Nora',
    title: 'Keeper of dusk',
    pronouns: 'she/her',
    appearance: 'A star-shaped brooch',
    avatar: '/2.webp'
  }
  expect((await edit(alex.id, update, token)).ok).toBe(true)
  for (const read of [host, guest])
    expect((await read('change')).members[3]).toMatchObject({ ...update, id: alex.id, role: 'guest' })
  expect((await edit(mira.id, { name: 'Lena' }, owner)).ok).toBe(true)
  expect((await guest('change')).members[0]).toMatchObject({
    name: 'Lena',
    title: mira.title,
    avatar: mira.avatar,
    role: 'host'
  })
  expect((await edit(alex.id, { title: 'Keeper of dawn' }, owner)).ok).toBe(true)
  expect((await guest('change')).members[3]).toMatchObject({ ...update, title: 'Keeper of dawn' })
  expect(db.snapshot().state.personas[0].name).toBe('Mira')
  expect(db.db.prepare('select name,appearance from lobby_members where id=?').get(alex.id)).toMatchObject({
    name: 'Nora',
    appearance: update.appearance
  })
  expect((await act({ type: 'message', text: 'Good morning' }, token)).ok).toBe(true)
  expect((await host('message')).messages[0]).toMatchObject({ senderName: 'Nora', senderAvatar: '/2.webp' })
  let messages: { content: string }[] = []
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    messages = JSON.parse(String(init.body)).messages
    return new Response('{"message":{"content":"Hello"}}\n')
  })
  await act({ type: 'speak', id: ai.id })
  await host('done')
  expect(messages[0].content).toContain('Nora · guest · Keeper of dawn · she/her · A star-shaped brooch')
  expect(messages[0].content).toContain('Lena · host')
  expect(messages.at(-1)?.content).toBe('[Nora]: Good morning')
})
it('prevents cross-seat edits, private media injection, duplicate names and edits after archive', async () => {
  const { owner, db, request, events, prefix, joinGuest, act } = await boot(5)
  const token = session(await joinGuest())
  await joinGuest('Kai')
  const room: Room = await (await events())('snapshot')
  const [host, ai, , guest, other] = room.members
  const edit = (id: string, data: object, cookie = token) =>
    request(prefix + 'members/' + id, cookie, data, {}, 'PATCH')
  for (const p of [host, ai, other]) expect((await edit(p.id, { name: 'Stolen' })).status).toBe(403)
  expect((await edit(guest.id, { name: 'Stolen' }, '')).status).toBe(403)
  expect((await edit(ai.id, { name: 'Wrong' }, owner)).status).toBe(403)
  expect((await edit(guest.id, { name: '  MIRA ' })).status).toBe(409)
  expect((await edit(guest.id, { name: ' ' })).status).toBe(400)
  expect((await edit(guest.id, { role: 'host' })).status).toBe(400)
  const path = await db.upload(readFileSync('public/1.webp'))
  expect((await edit(guest.id, { avatar: path })).status).toBe(403)
  const { state, revision } = db.snapshot()
  state.personas[0].avatar = path
  db.save(state, revision)
  expect((await edit(guest.id, { avatar: path })).status).toBe(403)
  expect((await edit(guest.id, { avatar: path }, owner)).ok).toBe(true)
  expect((await edit(guest.id, { avatar: path, pronouns: 'they/them' })).ok).toBe(true)
  await act({ type: 'archive' })
  expect((await edit(guest.id, { name: 'Closed' })).status).toBe(409)
  expect((await edit(host.id, { name: 'Closed' }, owner)).status).toBe(409)
})
it('atomically edits the cast, preserves guest tokens, enforces capacity and broadcasts updates', async () => {
  const { joinGuest, events, patch, db, request, prefix } = await boot()
  const token = session(await joinGuest())
  const reader = await events(token),
    initial: Room = await reader('snapshot')
  const [, a, b] = initial.members
  expect((await patch({ title: 'No' }, token)).status).toBe(403)
  expect((await patch({ maxParticipants: 3 })).status).toBe(409)
  expect((await patch({ aiMembers: [] })).status).toBe(400)
  expect(
    (
      await patch({
        title: 'New',
        scenario: 'Rain',
        turnMode: 'queue',
        maxParticipants: 5,
        aiMembers: [
          { id: a.id, provider: 'UnoRouter', model: 'gpt-5', thinkingMode: 'budget', directorNote: 'Watch' },
          { id: b.id }
        ]
      })
    ).ok
  ).toBe(true)
  const updated = await reader('change')
  expect(updated).toMatchObject({ title: 'New', scenario: 'Rain', turnMode: 'queue', maxParticipants: 5 })
  expect(updated.members[1]).toMatchObject({
    id: a.id,
    provider: 'UnoRouter',
    model: 'gpt-5',
    thinkingMode: 'budget',
    note: 'Watch'
  })
  expect((await patch({ aiMembers: [{ id: a.id, characterId: 'rowan' }] })).ok).toBe(true)
  const change = await reader('change')
  expect(change.members[1]).toMatchObject({ id: a.id, name: 'Kael Thorn' })
  expect(change.members).toHaveLength(3)
  expect(change.scenario).toBe('Rain')
  expect((await patch({ aiMembers: [{ id: a.id }, roster[0]] })).ok).toBe(true)
  expect((await reader('change')).members).toHaveLength(4)
  expect((await request(prefix + 'snapshot', token)).ok).toBe(true)
  expect(db.db.prepare('select count(*) as n from lobby_members').get()?.n).toBe(4)
})
it('stores WebP covers, scopes the full image and exposes only a small invitation preview', async () => {
  const { owner, base, patch, joinGuest, prefix, request, create } = await boot()
  const token = session(await joinGuest())
  const upload = (cookie: string) =>
    fetch(base + 'lobbies/cover', {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/octet-stream', 'X-Lorekeeper': '1' },
      body: readFileSync('public/0.webp')
    })
  expect((await upload(token)).status).toBe(403)
  const { cover } = await (await upload(owner)).json()
  expect((await patch({ cover })).ok).toBe(true)
  expect((await request(prefix + 'cover')).status).toBe(403)
  const other = await create({ ...config, cover })
  expect((await request('lobbies/' + other + '/cover', token)).status).toBe(403)
  const image = await request(prefix + 'cover', token)
  expect(image.headers.get('content-type')).toBe('image/webp')
  const full = Buffer.from(await image.arrayBuffer())
  const gate = await (await request(prefix + 'gate')).json()
  expect(gate.seats).toBe(4)
  expect(gate.banner).toMatch(/^data:image\/webp;base64,/)
  expect(Buffer.from(gate.banner.split(',')[1], 'base64').length).toBeLessThan(full.length)
  expect((await patch({ cover: null })).ok).toBe(true)
  expect((await request(prefix + 'cover', token)).status).toBe(404)
})
it('keeps loopback guest solo separate from the owner, checks enabled models and respects opt-out', async () => {
  const { owner, db, request } = await boot()
  const { state, revision } = db.snapshot()
  state.characters[0].notes = 'private note'
  state.characters[0].system_prompt = 'secret rules'
  state.template = 'host template'
  db.save(state, revision)
  for (const path of ['state', 'sharing', 'lobbies']) expect((await request(path)).status).toBe(403)
  expect((await (await request('sharing', owner)).json()).link).toContain('#owner=private-test')
  const catalog = await (await request('guest/catalog')).json()
  expect(catalog.providers).toEqual([
    { provider: 'OpenRouter', ready: true },
    { provider: 'UnoRouter', ready: false },
    { provider: 'Ollama', ready: true }
  ])
  expect(catalog.models.map((m: { provider: string }) => m.provider)).toEqual(['OpenRouter', 'Ollama'])
  expect(JSON.stringify(catalog)).not.toMatch(
    /secret|host template|The Starless Atlas|private note|overrides|allowGuestSolo|private-test/
  )
  const input = {
    characterId: 'vesper',
    name: 'Alex',
    provider: 'OpenRouter',
    model: starter.id,
    thinkingMode: 'high',
    messages: [{ role: 'user', text: 'Hi there' }]
  }
  expect((await request('guest/generate', '', { ...input, model: 'other' })).status).toBe(400)
  expect((await request('guest/generate', '', { ...input, messages: [{ role: 'system', text: 'test' }] })).status).toBe(
    400
  )
  let body = ''
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    body = String(init.body)
    return new Response(
      'data: {"choices":[{"delta":{"reasoning":"plan","content":"Good evening [[roll:d8 | Luck]]"}}]}\n\n'
    )
  })
  const generated = await (await request('guest/generate', '', input)).text()
  expect(generated).toMatch(/thought_delta.*plan/)
  expect(generated).toMatch(/delta.*Good evening/)
  expect(generated).toContain('done')
  expect(generated).toMatch(/"event":"roll".*"die":"d8"/)
  expect(generated).not.toContain('[[roll:')
  expect(body).toContain('Never invent the result')
  expect(generated + body).not.toMatch(/secret|private note|host template|The Starless Atlas/)
  expect(body).toContain('Alex')
  expect(db.snapshot().revision).toBe(revision + 1)
  state.allowGuestSolo = false
  db.save(state, revision + 1)
  expect((await request('guest/catalog')).status).toBe(403)
  expect((await request('guest/generate', '', input)).status).toBe(403)
  expect((await request('dice/roll', '', { die: 'd6' })).status).toBe(403)
  expect((await request('dice/roll', owner, { die: 'd6' })).ok).toBe(true)
  expect((await (await request('guest/status')).json()).enabled).toBe(false)
})
it('uses themed dialogs throughout the client', () => {
  for (const file of globSync('src/**/*.{ts,tsx,js,jsx}'))
    expect(readFileSync(file, 'utf8'), file).not.toMatch(/\b(?:confirm|alert|prompt)\s*\(/)
})
it('restores a read-only room and deletes an active stream and its entire transcript', async () => {
  const { owner, act, request, events, prefix, code, joinGuest, db } = await boot()
  const token = session(await joinGuest())
  const read = await events(token),
    initial = await read('snapshot')
  const remove = (cookie: string) => request('lobbies/' + code, cookie, undefined, {}, 'DELETE')
  await act({ type: 'archive' })
  expect((await read('change')).status).toBe('archived')
  expect((await act({ type: 'message', text: 'Hi' }, token)).status).toBe(409)
  expect((await request(prefix + 'restore', token, {})).status).toBe(403)
  expect((await remove(token)).status).toBe(403)
  expect((await request(prefix + 'restore', owner, {})).ok).toBe(true)
  expect((await read('change')).status).toBe('active')
  expect((await act({ type: 'message', text: 'Hi' }, token)).ok).toBe(true)
  let signal: AbortSignal | undefined
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    signal = init.signal!
    return new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode('{"message":{"content":"partial"}}\n'))
          init.signal!.addEventListener('abort', () => c.error(init.signal!.reason))
        }
      })
    )
  })
  await act({ type: 'speak', id: initial.members[1].id })
  await read('delta')
  expect((await remove(owner)).ok).toBe(true)
  expect(await read('lobby_deleted')).toBe(true)
  expect(signal?.aborted).toBe(true)
  expect((await request(prefix + 'gate')).status).toBe(404)
  for (const table of ['lobbies', 'lobby_members', 'lobby_messages', 'lobby_media'])
    expect(db.db.prepare('select count(*) as n from ' + table).get()?.n).toBe(0)
})
it('scopes uploaded images to a lobby, streams them and passes WebP parts and temperature to the speaker', async () => {
  const { owner, act, request, events, prefix, joinGuest, base, create, patch, db, code } = await boot()
  const token = session(await joinGuest())
  const upload = (cookie: string, body = readFileSync('public/1.webp')) =>
    fetch(base + prefix + 'upload', {
      method: 'POST',
      headers: { cookie, 'X-Lorekeeper': '1', 'Content-Type': 'application/octet-stream' },
      body
    })
  expect((await upload('')).status).toBe(403)
  expect((await upload(token, Buffer.from('bad'))).status).toBe(400)
  const { file } = await (await upload(token)).json()
  const image = await request(prefix + 'media/' + file, token)
  expect(image.status).toBe(200)
  expect(image.headers.get('content-type')).toBe('image/webp')
  expect((await request(prefix + 'media/' + file)).status).toBe(403)
  const other = await create()
  expect((await request('lobbies/' + other + '/media/' + file, owner)).status).toBe(403)
  expect((await act({ type: 'message', images: [file] }, owner)).status).toBe(403)
  expect((await act({ type: 'message', images: ['/media/secret.png'] }, token)).status).toBe(400)
  expect((await patch({ temperature: 2.1 })).status).toBe(400)
  expect((await patch({ temperature: 1.28 })).ok).toBe(true)
  const read = await events(),
    room = await read('snapshot')
  await act({ type: 'message', text: 'Look', images: [file] }, token)
  expect((await read('message')).messages[0].images).toEqual([file])
  let body: any
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    body = JSON.parse(String(init.body))
    return new Response('{"message":{"content":"Seen"}}\n')
  })
  await act({ type: 'speak', id: room.members[1].id })
  await read('done')
  expect(body.temperature).toBe(1.28)
  expect(body.messages.at(-1).content[1].image_url.url).toMatch(/^data:image\/webp;base64,/)
  await act({ type: 'archive' })
  expect((await request('lobbies/' + code, owner, undefined, {}, 'DELETE')).ok).toBe(true)
  expect(db.db.prepare('select count(*) as n from lobby_media').get()?.n).toBe(0)
})
it('shows cached cloud models without granting generation until the host supplies a key', async () => {
  const { db, request } = await boot()
  db.put('UnoRouter', [{ ...starter, provider: 'UnoRouter' }])
  db.setKey('OpenRouter', '')
  const input = {
    characterId: 'vesper',
    name: 'Alex',
    provider: 'UnoRouter',
    model: starter.id,
    messages: [{ role: 'user', text: 'Hi' }]
  }
  const catalog = await (await request('guest/catalog')).json()
  expect(catalog.models.map((m: { provider: string }) => m.provider)).toEqual(['OpenRouter', 'UnoRouter', 'Ollama'])
  expect(catalog.providers.map((p: { ready: boolean }) => p.ready)).toEqual([false, false, true])
  expect((await request('guest/generate', '', input)).status).toBe(403)
  db.setKey('UnoRouter', 'private-uno-key')
  const ready = await (await request('guest/catalog')).json()
  expect(ready.providers[1].ready).toBe(true)
  expect(JSON.stringify(ready)).not.toContain('private-uno-key')
  let path = ''
  vi.stubGlobal('fetch', async (u: string) => {
    path = u
    return new Response('{"message":{"content":"Hello"}}\n')
  })
  expect(await (await request('guest/generate', '', input)).text()).toContain('Hello')
  expect(path).toContain('api.unorouter.com')
})
it('proxies guest sampling and inline images without resolving private media paths', async () => {
  const { base, request, db } = await boot()
  const { file } = await (
    await fetch(base + 'guest/upload', {
      method: 'POST',
      headers: { 'X-Lorekeeper': '1', 'Content-Type': 'application/octet-stream' },
      body: readFileSync('public/2.webp')
    })
  ).json()
  const input = {
    characterId: 'vesper',
    name: 'Alex',
    provider: 'OpenRouter',
    model: starter.id,
    temperature: 0.31,
    maxTokens: 720,
    mode: 'high',
    messages: [{ role: 'user', text: 'Look', images: [file] }]
  }
  expect(
    (
      await request('guest/generate', '', {
        ...input,
        messages: [{ role: 'user', text: 'Hi', images: ['/media/secret.png'] }]
      })
    ).status
  ).toBe(400)
  expect((await request('guest/generate', '', { ...input, temperature: -1 })).status).toBe(400)
  let body: any,
    url = ''
  vi.stubGlobal('fetch', async (u: string, init: RequestInit) => {
    url = u
    body = JSON.parse(String(init.body))
    return new Response('{"message":{"content":"Seen"}}\n')
  })
  expect(await (await request('guest/generate', '', input)).text()).toContain('Seen')
  expect(url).toContain('openrouter.ai')
  expect(body).toMatchObject({ model: starter.id, temperature: 0.31, max_tokens: 720, reasoning: { effort: 'high' } })
  expect(body.messages.at(-1).content[1].image_url.url).toMatch(/^data:image\/webp;base64,/)
  const { state, revision } = db.snapshot()
  state.caption = true
  db.save(state, revision)
  const calls: any[] = []
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    calls.push(JSON.parse(String(init.body)))
    return Response.json({ message: { content: 'A silver lamp' } })
  })
  await (await request('guest/generate', '', { ...input, provider: 'Ollama', model: 'qwen3:8b', mode: 'on' })).text()
  expect(calls[0].model).toBe('moondream')
  expect(calls[1].messages.at(-1).content).toContain('A silver lamp')
})
it('guards every studio route and validates capacity, character slots and guest tokens', async () => {
  const { db, request, owner, create, code, prefix, joinGuest, act } = await boot()
  expect(code).toMatch(/^[A-HJKMNP-Z2-9]{6}$/)
  for (const data of [
    { maxParticipants: 2 },
    { maxParticipants: 6 },
    { roster: [] },
    { roster: [roster[0], roster[0]] },
    { maxParticipants: 3, roster: [...roster, roster[0]] }
  ])
    expect((await request('lobbies', owner, { ...config, ...data })).status).toBe(400)
  expect((await request('owner', '', { secret: 'incorrect' })).status).toBe(403)
  await act({ type: 'lock', locked: true })
  expect((await joinGuest()).status).toBe(409)
  await act({ type: 'lock', locked: false })
  const joined = await joinGuest(),
    cookie = session(joined),
    { me } = await joined.json()
  expect(joined.headers.get('set-cookie')).toMatch(/HttpOnly/)
  const row = db.db.prepare('select tokenHash from lobby_members where id=?').get(me)!
  expect(row.tokenHash).toMatch(/^[a-f0-9]{64}$/)
  expect(row.tokenHash).not.toBe(cookie.split('=')[1])
  expect((await joinGuest('Kai')).status).toBe(409)
  for (const path of ['state', 'lobbies', 'providers/ollama/models'])
    expect((await request(path, cookie)).status).toBe(403)
  for (const path of ['key', 'generate', 'import/lorekeeper-old', 'refresh', 'lobbies']) {
    expect((await request(path, cookie, {})).status).toBe(403)
  }
  expect((await act({ type: 'speak', id: 'a' }, cookie)).status).toBe(403)
  expect((await act({ type: 'lock', locked: true }, cookie)).status).toBe(403)
  expect((await request(prefix + 'events', cookie + 'bad')).status).toBe(403)
  const other = await create({ ...config, maxParticipants: 3 })
  expect((await request('lobbies/' + other + '/events', cookie)).status).toBe(403)
  expect((await act({ type: 'kick', id: me })).ok).toBe(true)
  expect((await act({ type: 'message', text: 'after kick' }, cookie)).status).toBe(403)
  expect((await joinGuest('Kai')).ok).toBe(true)
})
it('fills all four AI seats, protects private cards and keeps the selected cast after a Codex change', async () => {
  const { db, request, owner, create } = await boot()
  const { state, revision } = db.snapshot()
  state.characters.push(
    { id: 'elf', name: 'Faye', description: 'Private elf lore' },
    { id: 'mage', name: 'Ross', description: 'Private mage lore' }
  )
  db.save(state, revision)
  const code = await create({
    title: 'The ice garden',
    host: { name: 'Vera', avatar: '/2.webp' },
    maxParticipants: 5,
    roster: [
      ...roster,
      { characterId: 'elf', provider: 'UnoRouter', model: 'gpt-5', thinkingMode: 'budget', budget: 1200 },
      { characterId: 'mage', provider: 'OpenRouter', model: starter.id }
    ]
  })
  const path = 'lobbies/' + code + '/'
  expect((await request(path + 'join', '', { name: 'One too many' })).status).toBe(409)
  const events = await request(path + 'events', owner)
  const reader = events.body!.pipeThrough(new TextDecoderStream()).getReader()
  const frame = (await reader.read()).value!
  expect(frame).not.toContain('Private elf lore')
  const room: Room = JSON.parse(frame.split('data: ')[1].split('\n')[0])
  expect(room.members.map((p) => p.name)).toEqual(['Vera', 'Seren Vale', 'Kael Thorn', 'Faye', 'Ross'])
  state.characters = []
  db.save(state, revision + 1)
  db.setKey('UnoRouter', 'private-uno')
  const calls: any[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) })
    return new Response('data: {"choices":[{"delta":{"content":"Ready"}}]}\n\n')
  })
  await request(path + 'action', owner, { type: 'speak', id: room.members[3].id })
  expect(calls[0].url).toContain('api.unorouter.com')
  expect(calls[0].body).toMatchObject({ model: 'gpt-5', reasoning: { max_tokens: 1200 } })
  expect(calls[0].body.messages[0].content).toContain('Private elf lore')
  expect(calls[0].body.messages[0].content).not.toContain('Private mage lore')
  let tail = ''
  while (!tail.includes('event: done')) tail += (await reader.read()).value
  expect(tail).toContain('"text":"Ready"')
  await reader.cancel()
})
it('restores guest access on restart and restricts media to portraits shared with the room', async () => {
  const { db, dir, owner, request, create } = await boot()
  const { state, revision } = db.snapshot()
  const portrait = await db.upload(readFileSync('public/0.webp'))
  const unrelated = await db.upload(readFileSync('public/1.webp'))
  state.characters[0].avatar = portrait
  db.save(state, revision)
  const code = await create(),
    path = 'lobbies/' + code + '/'
  const cookie = session(await request(path + 'join', '', { name: 'Rae' }))
  expect((await request(path + 'action', cookie, { type: 'message', text: 'Hi there' })).ok).toBe(true)
  const restarted = new Storage(dir),
    server = appFor(restarted).listen(0, '127.0.0.1')
  await once(server, 'listening')
  cleanup.push(() => {
    server.closeAllConnections()
    server.close()
    restarted.db.close()
  })
  const base = 'http://127.0.0.1:' + (server.address() as { port: number }).port
  const get = (url: string, token = cookie) =>
    fetch(base + url, { headers: { cookie: token }, signal: AbortSignal.timeout(3000) })
  const room = '/api/' + path
  expect((await get('/api/state', owner)).ok).toBe(true)
  expect((await get('/api/state')).status).toBe(403)
  expect((await get(portrait)).status).toBe(403)
  expect((await get(room + 'portrait?file=' + unrelated.slice(7))).status).toBe(403)
  const image = await get(room + 'portrait?file=' + portrait.slice(7))
  expect(image.headers.get('content-type')).toBe('image/png')
  expect(Buffer.from(await image.arrayBuffer())).toEqual(db.image(portrait))
  const stream = await get(room + 'events')
  const reader = stream.body!.pipeThrough(new TextDecoderStream()).getReader()
  expect((await reader.read()).value).toContain('Hi there')
  await reader.cancel()
})
it('streams joins, presence, typing, messages, edits, deletes and AI tokens to two subscribers', async () => {
  const { events, joinGuest, act } = await boot(5)
  const host = await events()
  const start: Room = await host('snapshot')
  const cookie = session(await joinGuest())
  const guest = await events(cookie)
  const joined = await host('join')
  expect(joined.members.at(-1).name).toBe('Alex')
  expect((await guest('snapshot')).members).toEqual(joined.members)
  async function both(event: string) {
    const [a, b] = await Promise.all([host(event), guest(event)])
    expect(a).toEqual(b)
    return a
  }
  const online = await both('presence')
  expect(online.online).toHaveLength(2)
  const third = session(await joinGuest('Kai'))
  expect((await both('join')).members.at(-1).name).toBe('Kai')
  await act({ type: 'leave' }, third)
  expect((await both('leave')).members).toEqual(joined.members)
  await act({ type: 'typing', active: true }, cookie)
  expect((await both('typing')).typing).toEqual([joined.members.at(-1).id])
  await act({ type: 'message', text: 'Hello' }, cookie)
  const msg = (await both('message')).messages[0]
  await act({ type: 'edit', id: msg.id, text: 'Welcome' }, cookie)
  expect((await both('change')).messages[0].text).toBe('Welcome')
  await act({ type: 'message', text: 'Host only' })
  const own = (await both('message')).messages.at(-1)
  expect((await act({ type: 'delete', id: own.id }, cookie)).status).toBe(403)
  await act({ type: 'delete', id: own.id })
  expect((await both('change')).messages).toHaveLength(1)
  vi.stubGlobal(
    'fetch',
    async () => new Response('data: {"choices":[{"delta":{"reasoning":"plan","content":"Hello, Alex"}}]}\n\n')
  )
  await act({ type: 'speak', id: start.members[1].id })
  expect(await both('thought')).toBe('plan')
  expect(await both('delta')).toBe('Hello, Alex')
  const result = await both('done')
  expect(result.messages.at(-1)).toMatchObject({
    text: 'Hello, Alex',
    senderName: 'Seren Vale',
    thought: 'plan',
    reasoningHidden: false
  })
  const reconnect = await events(cookie, '2')
  expect((await reconnect('snapshot')).messages).toEqual(result.messages)
  await act({ type: 'kick', id: msg.memberId })
  expect(await guest('removed')).toBe(true)
  expect((await host('leave')).members).toHaveLength(3)
})
it('only lets the owner edit AI thoughts and broadcasts both fields to the room', async () => {
  const { request, joinGuest, prefix, owner, events, act, db } = await boot()
  const token = session(await joinGuest())
  const host = await events()
  const guest = await events(token)
  const initial: Room = await host('snapshot')
  const patch = (id: string, data: object, cookie = owner) =>
    request(prefix + 'messages/' + id, cookie, data, {}, 'PATCH')
  await act({ type: 'message', text: 'Question' }, token)
  const question = (await host('message')).messages[0]
  expect((await patch(question.id, { thought: 'Private' }, token)).status).toBe(403)
  expect((await patch(question.id, { text: 'Revision' }, token)).ok).toBe(true)
  expect((await guest('change')).messages[0].text).toBe('Revision')
  await host('change')
  vi.stubGlobal(
    'fetch',
    async () => new Response('data: {"choices":[{"delta":{"reasoning":"Notes","content":"Reply"}}]}\n\n')
  )
  await act({ type: 'speak', id: initial.members[1].id })
  const reply = (await host('done')).messages.at(-1)
  expect((await patch(reply.id, { thought: 'Denied', text: 'Forged' }, token)).status).toBe(403)
  expect((await patch(reply.id, { thought: 'Denied' }, '')).status).toBe(403)
  expect((await patch(reply.id, { text: 'Forged' }, token)).status).toBe(403)
  expect((await act({ type: 'edit', id: question.id, text: 'Bad', thought: 'Denied' }, token)).status).toBe(403)
  expect((await patch(reply.id, { thought: 'Better notes' })).ok).toBe(true)
  for (const read of [guest, host])
    expect((await read('change')).messages.at(-1)).toMatchObject({ text: 'Reply', thought: 'Better notes' })
  expect((await patch(reply.id, { thought: 'Final notes', text: 'Final answer' })).ok).toBe(true)
  const expected = { thought: 'Final notes', text: 'Final answer' }
  for (const read of [guest, host]) expect((await read('change')).messages.at(-1)).toMatchObject(expected)
  expect(db.db.prepare('SELECT text,thought FROM lobby_messages WHERE id=?').get(reply.id)).toMatchObject(expected)
  const { id } = await (await request(prefix + 'rooms', owner, { name: 'Elsewhere' })).json()
  await request(prefix + 'rooms/' + id + '/move', owner, {})
  expect((await patch(reply.id, { thought: 'Wrong room' })).status).toBe(403)
})

it('previews a second room without moving an AI or importing its current room history', async () => {
  const { request, joinGuest, prefix, owner, act } = await boot()
  const token = session(await joinGuest('Hall visitor'))
  const snapshot = async (): Promise<Room> => (await request(prefix + 'snapshot', owner)).json()
  const { members, roomId: hall } = await snapshot()
  const [, first, second] = members
  await act({ type: 'message', text: 'Hall conversation' }, token)
  const { id } = await (await request(prefix + 'rooms', owner, { name: 'Kitchen', description: 'Warm hearth' })).json()
  const move = (memberId: string) => request(prefix + 'rooms/' + id + '/move', owner, { memberId })
  await move('self')
  await act({ type: 'message', text: 'The kettle sings.' })
  const path = prefix + 'prompt-preview?roomId=' + id
  expect((await request(path, token)).status).toBe(403)
  expect((await request(path + '&aiId=' + second.id, token)).status).toBe(403)
  for (const actor of [first, second]) {
    const res = await request(actor === first ? path : path + '&aiId=' + actor.id, owner)
    expect(res.status).toBe(200)
    const { messages } = await res.json()
    const system = messages[0].content
    expect(system).toContain('Current room: Kitchen\nWarm hearth')
    expect(system).toContain('You are exclusively ' + actor.name)
    const cast = system.split('Active scene cast\n')[1].split('\n\nCharacter card')[0]
    expect(cast).toContain('Mira')
    expect(cast).not.toContain(actor.name)
    expect(messages[1].content).toBe('[Mira]: The kettle sings.')
    expect(JSON.stringify(messages)).not.toMatch(/Hall conversation|Hall visitor/)
  }
  expect((await snapshot()).members.filter((p) => p.kind === 'ai').every((p) => p.roomId === hall)).toBe(true)
  await move(second.id)
  const local = await (await request(path, owner)).json()
  expect(local.messages[0].content).toContain('You are exclusively ' + second.name)
  expect((await request(path + '&aiId=' + members[0].id, owner)).status).toBe(404)
})

it('previews the exact room dialogue sent to the chosen model with its context budget, for the owner only', async () => {
  const { request, joinGuest, prefix, owner, events, act } = await boot()
  const token = session(await joinGuest('Hidden visitor'))
  const host = await events()
  const room: Room = await host('snapshot')
  const [, ai, other] = room.members
  const { id } = await (
    await request(prefix + 'rooms', owner, { name: 'Kitchen', description: 'Pale moonlight' })
  ).json()
  await act({ type: 'message', text: 'Private conversation' }, token)
  const move = (memberId: string) => request(prefix + 'rooms/' + id + '/move', owner, { memberId })
  await move('self')
  await move(ai.id)
  await act({ type: 'message', text: 'Find the key.' })
  await request(prefix + 'roll', owner, { die: 'd20', label: 'Search' })
  const preview = (cookie: string, aiId = ai.id, roomId = id) =>
    request(prefix + 'prompt-preview?roomId=' + roomId + '&aiId=' + aiId, cookie)
  expect((await preview(token)).status).toBe(403)
  expect((await preview('')).status).toBe(403)
  expect((await preview(owner, other.id)).status).toBe(200)
  expect((await preview(owner, other.id, 'missing')).status).toBe(404)
  const hall = await (await preview(owner, other.id, room.roomId)).json()
  expect(hall.messages[0].content).toContain('Current room: Main hall')
  expect(hall.messages[1].content).toContain('Private conversation')
  expect(JSON.stringify(hall)).not.toContain('Find the key.')
  const result = await preview(owner)
  expect(result.status).toBe(200)
  const plan = await result.json()
  expect(plan.messages[0].content).toContain('Current room: Kitchen\nPale moonlight')
  expect(plan.messages[0].content).toContain('You are exclusively ' + ai.name)
  expect(plan.messages[0].content).toContain('[[roll:d20')
  expect(plan.messages[1].content).toBe('[Mira]: Find the key.')
  expect(plan.messages[2].content).toContain('Search')
  expect(JSON.stringify(plan)).not.toMatch(/Hidden visitor|Private conversation|secret-key|Kael Thorn/)
  expect(plan.system).toBeGreaterThan(0)
  expect(plan.history).toBeGreaterThan(0)
  expect(plan.reserve).toBe(2048)
  expect(plan.available + plan.system + plan.history + plan.reserve).toBe(plan.window)
  expect(plan.dropped).toBe(0)
  let sent: unknown
  vi.stubGlobal('fetch', async (_url: string, options: RequestInit) => {
    sent = JSON.parse(String(options.body)).messages
    return new Response('data: {"choices":[{"delta":{"content":"Ready"}}]}\n\n')
  })
  await act({ type: 'speak', id: ai.id })
  await host('done')
  expect(sent).toEqual(plan.messages.map(({ role, content }: { role: string; content: string }) => ({ role, content })))
})

it('routes sequential turns, reconnects mid-stream and aborts the active request and queued turns', async () => {
  const { act, events, patch } = await boot()
  const read = await events(),
    room: Room = await read('snapshot')
  const [, a, b] = room.members
  const calls: { url: string; body: any; signal: AbortSignal }[] = []
  let finish!: () => void
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)), signal: init.signal! })
    return new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"message":{"content":"partial"}}\n'))
          finish = () => controller.close()
          init.signal!.addEventListener('abort', () => controller.error(init.signal!.reason))
        }
      })
    )
  })
  const speak = (id: string) => act({ type: 'speak', id })
  await speak(a.id)
  expect(await read('delta')).toBe('partial')
  expect((await speak(b.id)).status).toBe(409)
  expect((await patch({ aiMembers: [{ id: b.id }] })).status).toBe(409)
  expect(calls[0].url).toContain('openrouter.ai')
  expect(calls[0].body).toMatchObject({ model: starter.id, reasoning: { effort: 'high' } })
  expect((await (await events(undefined, '1'))('snapshot')).live.text).toBe('partial')
  await act({ type: 'director', turnMode: 'queue', autoReply: true })
  await speak(b.id)
  expect(calls).toHaveLength(1)
  finish()
  await read('done')
  await read('delta')
  expect(calls[1].url).toContain('/api/chat')
  expect(calls[1].body).toMatchObject({ model: 'qwen3:8b', think: true })
  expect(calls[1].body.messages.at(-1)).toEqual({ role: 'user', content: '[Seren Vale]: partial' })
  await speak(a.id)
  await act({ type: 'stop' })
  expect((await read('done')).messages).toHaveLength(1)
  expect(calls[1].signal.aborted).toBe(true)
  expect(calls).toHaveLength(2)
  for (const ai of [a, b]) {
    await act({ type: 'message', text: 'Continue' })
    expect((await read('start')).live.memberId).toBe(ai.id)
    await read('delta')
    finish()
    await read('done')
  }
})
it('supports five seats, rotates invitations, and persists the archived transcript separately from solo state', async () => {
  const { owner, request, dir, create } = await boot()
  const code = await create({ ...config, maxParticipants: 5, roster: roster.slice(0, 1) })
  const path = 'lobbies/' + code + '/'
  const cookies = []
  for (const name of ['One', 'Two', 'Three']) cookies.push(session(await request(path + 'join', '', { name })))
  expect((await request(path + 'join', '', { name: 'Four' })).status).toBe(409)
  await request(path + 'action', cookies[0], { type: 'message', text: 'Remember me' })
  await request(path + 'action', owner, { type: 'rotate' })
  expect((await request(path + 'gate')).status).toBe(404)
  const other = new Storage(dir)
  try {
    const room = other.db.prepare('select * from lobbies where maxParticipants=5').get()!
    expect(room.code).not.toBe(code)
    expect(other.db.prepare('select text from lobby_messages where lobbyId=?').get(room.id)?.text).toBe('Remember me')
    const next = 'lobbies/' + room.code + '/'
    expect((await request(next + 'action', cookies[0], { type: 'leave' })).ok).toBe(true)
    expect((await request(next + 'action', owner, { type: 'archive' })).ok).toBe(true)
    expect((await request(next + 'action', cookies[1], { type: 'message', text: 'no' })).status).toBe(409)
    expect(other.snapshot().revision).toBe(0)
  } finally {
    other.db.close()
  }
})

it('migrates a pre-room database twice without changing sessions or losing history', async () => {
  const { db, dir, joinGuest, act, prefix, request } = await boot()
  const token = session(await joinGuest())
  await act({ type: 'message', text: 'Before rooms' }, token)
  db.db.exec(`DROP INDEX room_history;
   ALTER TABLE lobby_messages DROP COLUMN roomId;
   ALTER TABLE lobby_messages DROP COLUMN rolls;
   ALTER TABLE lobby_messages DROP COLUMN systemKind;
   ALTER TABLE lobby_members DROP COLUMN roomId;
   DROP TABLE lobby_rooms;`)
  for (let pass = 0; pass < 2; pass++) {
    const upgraded = new Storage(dir)
    upgraded.db.close()
    const r: Room = await (await request(prefix + 'snapshot', token)).json()
    expect(r.rooms).toHaveLength(1)
    expect(r.rooms[0]).toMatchObject({ name: 'Main hall', dormant: false, isDefault: true })
    expect(r.members.every((p) => p.roomId === r.roomId)).toBe(true)
    expect(r.messages[0]).toMatchObject({ roomId: r.roomId, text: 'Before rooms', rolls: [] })
  }
})
it('authorizes room CRUD, isolates histories, and resumes only when the last seat left', async () => {
  const { request, owner, prefix, joinGuest, act, events, db } = await boot()
  const token = session(await joinGuest())
  const snap = async (cookie = owner): Promise<Room> => (await request(prefix + 'snapshot', cookie)).json()
  const { roomId: hall, members } = await snap()
  const guest = members[3],
    ai = members[1]
  const read = await events(token)
  await act({ type: 'message', text: 'The distant bells' })
  const create = await request(prefix + 'rooms', token, { name: 'Kitchen' })
  expect(create.status).toBe(201)
  const { id } = await create.json()
  const path = prefix + 'rooms/' + id
  const move = (room: string, memberId = 'self', cookie = owner) =>
    request(prefix + 'rooms/' + room + '/move', cookie, { memberId })
  expect((await read('lobby_updated')).rooms).toHaveLength(2)
  expect((await request(path, token, { name: 'Old tower' }, {}, 'PATCH')).status).toBe(403)
  expect((await request(path, owner, { name: 'Galley', description: 'Chilly' }, {}, 'PATCH')).ok).toBe(true)
  expect((await snap()).rooms[1].name).toBe('Galley')
  expect((await move(id, ai.id, token)).status).toBe(403)
  await move(id, 'self', token)
  expect((await snap(token)).messages).toEqual([])
  await act({ type: 'message', text: 'Bread' }, token)
  expect((await snap()).messages.map((m) => m.text)).toEqual(['The distant bells'])
  await move(id, ai.id)
  expect((await act({ type: 'speak', id: ai.id })).status).toBe(400)
  await move(hall, guest.id)
  expect((await snap()).rooms[1].dormant).toBe(false)
  await move(hall, ai.id)
  expect((await snap()).rooms[1].dormant).toBe(true)
  for (let visit = 0; visit < 10; visit++) {
    await move(id)
    expect((await snap()).messages.map((m) => m.text)).toEqual(['Bread'])
    await move(hall)
  }
  expect(db.db.prepare("SELECT count(*) AS n FROM lobby_messages WHERE systemKind='scene_resumed'").get()?.n).toBe(0)
  await move(id)
  expect((await snap()).rooms[1].dormant).toBe(true)
  await act({ type: 'message', text: 'Tea' })
  const scene = await snap()
  expect(scene.rooms[1]).toMatchObject({ dormant: false, messageCount: 2 })
  expect(scene.messages.map((m) => m.text)).toEqual(['Bread', '', 'Tea'])
  expect(scene.messages[1]).toMatchObject({ senderKind: 'system', systemKind: 'scene_resumed', senderName: 'Mira' })
  await move(id, ai.id)
  await move(hall)
  await move(id)
  await act({ type: 'message', text: 'More tea' })
  expect(db.db.prepare("SELECT count(*) AS n FROM lobby_messages WHERE systemKind='scene_resumed'").get()?.n).toBe(1)
  expect((await request(path, token, undefined, {}, 'DELETE')).status).toBe(403)
  expect((await request(prefix + 'rooms/' + hall, owner, undefined, {}, 'DELETE')).status).toBe(409)
  expect((await request(path, owner, undefined, {}, 'DELETE')).ok).toBe(true)
  expect((await snap()).members.every((p) => p.roomId === hall)).toBe(true)
  expect((await snap()).messages.map((m) => m.text)).toEqual(['The distant bells'])
})
it.each(['roll', 'ai'])('resumes once on the first %s and credits the first entrant', async (first) => {
  const { request, owner, prefix, joinGuest, act, events, db } = await boot()
  const token = session(await joinGuest('Kyle'))
  const snap = async (): Promise<Room> => (await request(prefix + 'snapshot', owner)).json()
  const { roomId: hall, members } = await snap()
  const ai = members[1]
  const { id } = await (await request(prefix + 'rooms', owner, { name: 'Kitchen' })).json()
  const move = (room: string, memberId = 'self', cookie = owner) =>
    request(prefix + 'rooms/' + room + '/move', cookie, { memberId })
  await move(id)
  await request(prefix + 'roll', owner, { die: 'd6' })
  await move(hall)
  await move(id, 'self', token)
  await move(id)
  await move(hall, 'self', token)
  await move(id, ai.id)
  const before = await snap()
  expect(before.rooms[1]).not.toHaveProperty('pendingResumeBy')
  expect(before.messages).toHaveLength(1)
  const read = await events()
  if (first === 'ai') {
    vi.stubGlobal('fetch', async () => new Response('data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n'))
    await act({ type: 'speak', id: ai.id })
    await read('done')
  } else {
    await request(prefix + 'roll', owner, { die: 'd20' })
    await read('message')
  }
  const scene = await snap()
  expect(scene.rooms[1].dormant).toBe(false)
  expect(scene.messages).toHaveLength(3)
  expect(scene.messages[1]).toMatchObject({ systemKind: 'scene_resumed', senderName: 'Kyle' })
  if (first === 'ai') expect(scene.messages[2]).toMatchObject({ senderKind: 'ai', text: 'Hello' })
  else expect(scene.messages[2].rolls?.[0].die).toBe('d20')

  // Deleting the only activity leaves a trailing separator. The next visit must reuse it.
  await act({ type: 'delete', id: scene.messages[2].id })
  await move(hall, ai.id)
  await move(hall)
  await move(id)
  await act({ type: 'message', text: 'Again' })
  expect((await snap()).messages.map((m) => m.systemKind || m.text)).toEqual(['', 'scene_resumed', 'Again'])
  expect(db.db.prepare('SELECT pendingResumeBy FROM lobby_rooms WHERE id=?').get(id)?.pendingResumeBy).toBeNull()
})

it('rolls back the separator if the first real post fails', async () => {
  const { db, request, owner, prefix, act } = await boot()
  const snap = async (): Promise<Room> => (await request(prefix + 'snapshot', owner)).json()
  const { roomId: hall } = await snap()
  const { id } = await (await request(prefix + 'rooms', owner, { name: 'Kitchen' })).json()
  const move = (room: string) => request(prefix + 'rooms/' + room + '/move', owner, {})
  await move(id)
  await act({ type: 'message', text: 'Before' })
  await move(hall)
  await move(id)
  db.db.exec(`CREATE TRIGGER reject_message BEFORE INSERT ON lobby_messages
      WHEN NEW.senderKind='human' BEGIN SELECT RAISE(ABORT,'Full'); END`)
  expect((await act({ type: 'message', text: 'Failed' })).ok).toBe(false)
  const failed = await snap()
  expect(failed.messages).toHaveLength(1)
  expect(failed.rooms[1].dormant).toBe(true)
  db.db.exec('DROP TRIGGER reject_message')
  await act({ type: 'message', text: 'Retry' })
  expect((await snap()).messages.map((m) => m.systemKind || m.text)).toEqual(['Before', 'scene_resumed', 'Retry'])
})

it('removes only redundant consecutive legacy dividers when upgrading rooms', async () => {
  const { db, dir, request, owner, prefix, act } = await boot()
  await act({ type: 'message', text: 'Before' })
  await act({ type: 'message', text: 'After' })
  db.db.exec(`UPDATE lobby_messages SET createdAt=createdAt+1000 WHERE text='After';
    ALTER TABLE lobby_rooms DROP COLUMN pendingResumeBy;`)
  const legacy = db.db
    .prepare(`INSERT INTO lobby_messages(id,lobbyId,roomId,memberId,senderName,senderKind,systemKind,createdAt)
    SELECT ?,lobbyId,roomId,memberId,?,'system','scene_resumed',createdAt FROM lobby_messages WHERE text='Before'`)
  for (const name of ['Kyle', 'Mira', 'Alex']) legacy.run(name, name)
  const upgraded = new Storage(dir)
  upgraded.db.close()
  const room: Room = await (await request(prefix + 'snapshot', owner)).json()
  expect(room.messages.map((m) => (m.systemKind ? m.senderName : m.text))).toEqual(['Before', 'Alex', 'After'])
})

it('broadcasts verified rolls and limits group AI context and output to its own room', async () => {
  const { request, owner, prefix, joinGuest, act, events } = await boot()
  const token = session(await joinGuest('Hidden visitor'))
  const host = await events(),
    guest = await events(token)
  const initial: Room = await host('snapshot')
  const { id } = await (await request(prefix + 'rooms', owner, { name: 'Kitchen', description: 'Secret soup' })).json()
  await request(prefix + 'rooms/' + id + '/move', token, {})
  await act({ type: 'message', text: 'Private bread' }, token)
  const result = await (
    await request(prefix + 'roll', owner, { die: 'd100', modifier: 20, label: 'Luck', value: 987 })
  ).json()
  expect(result.value).toBeLessThanOrEqual(100)
  expect(result.total).toBe(result.value + 20)
  await host('rooms')
  expect((await host('message')).messages[0].rolls).toEqual([result])
  await guest('message')
  expect(JSON.stringify(await guest('rooms'))).not.toContain(result.id)
  let prompt = ''
  vi.stubGlobal('fetch', async (_url: string, options: RequestInit) => {
    prompt = String(options.body)
    return new Response(
      'data: {"choices":[{"delta":{"content":"Ready [[ro"}}]}\n\ndata: {"choices":[{"delta":{"content":"ll:d20-3 | Luck]]"}}]}\n\n'
    )
  })
  await act({ type: 'speak', id: initial.members[1].id })
  const final = await host('done')
  expect(prompt).toContain('Current room: Main hall')
  expect(prompt).toContain('Kitchen')
  expect(prompt).not.toMatch(/Secret soup|Hidden visitor|Private bread/)
  expect(final.messages[1].text).toBe('Ready ')
  expect(final.messages[1].rolls[0]).toMatchObject({ die: 'd20', modifier: -3, label: 'Luck' })
  expect(JSON.stringify(await guest('rooms'))).not.toMatch(/Ready|Luck|\[\[roll/)
  const reconnected = await events()
  expect((await reconnected('snapshot')).messages).toEqual(final.messages)
})

it('runs concurrent room directors and only stops the current room', async () => {
  const { request, owner, prefix, joinGuest, act, events } = await boot()
  const token = session(await joinGuest())
  const read = await events()
  const start: Room = await read('snapshot')
  const [, first, second] = start.members
  const { id } = await (await request(prefix + 'rooms', owner, { name: 'West stair' })).json()
  const move = (roomId: string, memberId = 'self') => request(prefix + 'rooms/' + roomId + '/move', owner, { memberId })
  await move(id, second.id)
  const calls: AbortSignal[] = []
  let finish!: () => void
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    calls.push(init.signal!)
    return new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"message":{"content":"voice ' + calls.length + '"}}\n'))
          if (calls.length === 1) finish = () => controller.close()
          init.signal!.addEventListener('abort', () => controller.error(init.signal!.reason))
        }
      })
    )
  })
  await act({ type: 'speak', id: first.id })
  expect(await read('delta')).toBe('voice 1')
  expect((await move(id, first.id)).status).toBe(409)
  await move(id)
  await act({ type: 'typing', active: true }, token)
  expect((await read('typing')).typing).toEqual([])
  expect((await act({ type: 'message', roomId: start.roomId, text: 'stale draft' })).status).toBe(409)
  expect((await act({ type: 'speak', id: second.id })).status).toBe(200)
  expect(await read('delta')).toBe('voice 2')
  await act({ type: 'stop' })
  expect((await read('done')).messages).toEqual([])
  expect(calls.map((s) => s.aborted)).toEqual([false, true])
  await move(start.roomId)
  finish()
  expect((await read('done')).messages[0].text).toBe('voice 1')
})
it('enforces a twelve-room limit, rejects cross-lobby moves and preserves membership on edits', async () => {
  const { request, owner, prefix, create, joinGuest, patch } = await boot()
  const other = await create(),
    token = session(await joinGuest())
  const snapshot = async (): Promise<Room> => (await request(prefix + 'snapshot', owner)).json()
  expect((await request(prefix + 'rooms', '', { name: 'No seat' })).status).toBe(403)
  for (let i = 1; i < 12; i++) expect((await request(prefix + 'rooms', token, { name: 'R' + i })).status).toBe(201)
  expect((await request(prefix + 'rooms', token, { name: 'Spillover' })).status).toBe(409)
  const { members, rooms } = await snapshot()
  const path = 'rooms/' + rooms[1].id + '/move'
  expect((await request('lobbies/' + other + '/' + path, owner, {})).status).toBe(404)
  await request(prefix + path, owner, { memberId: members[1].id })
  expect((await patch({ aiMembers: [{ id: members[1].id }, { id: members[2].id }] })).ok).toBe(true)
  expect((await snapshot()).members[1].roomId).toBe(rooms[1].id)
})
