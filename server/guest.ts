import type { Express } from 'express'
import { z } from 'zod'
import type { Storage } from './storage.ts'
import { generate } from './providers.ts'
import { seed } from './seed.ts'
import { providers, efforts, modes, type Provider } from '../src/domain/capabilities.ts'
import type { Chat, State } from '../src/domain/state.ts'

const body = z.object({
  characterId: z.string(),
  provider: z.enum(providers),
  model: z.string(),
  thinkingMode: z.enum(['auto', 'off', 'on', 'budget', ...efforts]).default('auto'),
  budget: z.number().int().min(1).max(8192).default(1024),
  name: z.string().trim().min(1).max(64),
  persona: z.string().max(1500).default(''),
  messages: z
    .array(z.object({ role: z.enum(['assistant', 'user']), text: z.string().max(32000) }))
    .min(1)
    .max(150)
})
function publicCards(s: State) {
  return s.characters.map(({ id, name, tagline, description, avatar, first_mes }) => ({
    id,
    name,
    tagline,
    description,
    first_mes,
    avatar: avatar?.startsWith('/media/') ? '/api/guest/portrait?id=' + encodeURIComponent(id) : avatar
  }))
}
function available(db: Storage) {
  const catalog = db.catalog()
  return providers.flatMap((provider: Provider) =>
    provider !== 'Ollama' && !db.get('key/' + provider)
      ? []
      : catalog[provider].map((m) => ({ provider, id: m.id, modes: modes(m), contextLength: m.contextLength }))
  )
}
export function guestRoutes(app: Express, db: Storage) {
  const active = new Set<AbortController>()
  app.get('/api/guest/status', (_, res) => res.json({ enabled: db.snapshot().state.allowGuestSolo !== false }))
  app.use('/api/guest', (req, res, next) => {
    const { state } = db.snapshot()
    if (state.allowGuestSolo === false) return res.status(403).json({ error: 'soloDisabled' })
    res.locals.state = state
    next()
  })
  app.get('/api/guest/catalog', (_, res) =>
    res.json({ characters: publicCards(res.locals.state), models: available(db) })
  )
  app.get('/api/guest/portrait', (req, res) => {
    const avatar = (res.locals.state as State).characters.find((c) => c.id === req.query.id)?.avatar
    if (!avatar?.startsWith('/media/')) return res.sendStatus(404)
    res.type('png').send(db.image(avatar))
  })
  app.post('/api/guest/generate', async (req, res) => {
    const input = body.parse(req.body)
    const card = publicCards(res.locals.state).find((c) => c.id === input.characterId)
    const model = available(db).find((m) => m.id === input.model && m.provider === input.provider)
    if (!card || !model?.modes.includes(input.thinkingMode) || input.messages.at(-1)?.role !== 'user')
      return res.status(400).json({ error: 'invalid' })
    if (active.size >= 4) return res.status(429).json({ error: 'busy' })
    // Construct a dedicated scene from the public projection. Never expand host templates, personas or private lore.
    const state = seed()
    state.characters = [card]
    state.personas = [{ id: 'guest', name: input.name, description: input.persona }]
    state.chats = []
    const chat: Chat = {
      id: 'guest',
      character: card.id,
      title: card.name,
      persona: 'guest',
      provider: input.provider,
      model: input.model,
      mode: input.thinkingMode,
      budget: input.budget,
      messages: input.messages.map((m, i) => ({ ...m, id: String(i) }))
    }
    const ac = new AbortController()
    active.add(ac)
    req.setTimeout(0)
    res.setTimeout(0)
    res.on('close', () => ac.abort())
    res
      .set({
        'Content-Type': req.query.buffer ? 'text/plain; charset=utf-8' : 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no'
      })
      .flushHeaders()
    const emit = (event: string, data: unknown) => {
      if (!res.destroyed) res.write('data: ' + JSON.stringify({ event, data }) + '\n\n')
    }
    try {
      await generate(db, state, chat, ac.signal, (type, data) => {
        if (type === 'delta' || type === 'thought_delta' || type === 'meta') emit(type, data)
      })
      emit('done', true)
    } catch (e) {
      emit('error', e instanceof Error && e.message === 'overflow' ? 'overflow' : 'providerError')
    } finally {
      active.delete(ac)
      res.end()
    }
  })
}
