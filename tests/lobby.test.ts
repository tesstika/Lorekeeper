import { it, expect, afterEach, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { Storage } from '../server/storage'
import { appFor } from '../server/main'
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
async function boot(maxParticipants = 4) {
  const dir = mkdtempSync(join(tmpdir(), 'lk-lobby-'))
  const db = new Storage(dir),
    server = appFor(db, 'private-test').listen(0, '127.0.0.1')
  await once(server, 'listening')
  db.setKey('OpenRouter', 'secret-key')
  db.put('Ollama', [ollamaModel('qwen3:8b', { capabilities: ['thinking'] })])
  const base = 'http://127.0.0.1:' + (server.address() as { port: number }).port + '/api/'
  const native = fetch
  const request = (path: string, cookie = '', data?: object, headers = {}) =>
    native(base + path, {
      method: data ? 'POST' : 'GET',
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
        expect(frame).not.toMatch(/secret-key|tokenHash|The Starless Atlas|template|astrolabe/)
        return JSON.parse(frame.split('data: ')[1])
      }
    }
  }
  return { db, dir, request, owner, create, code, prefix, joinGuest, act, events }
}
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
it('routes sequential turns, reconnects mid-stream and aborts the active request and queued turns', async () => {
  const { act, events } = await boot()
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
