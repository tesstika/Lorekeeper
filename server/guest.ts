import type { Express } from 'express'
import { z } from 'zod'
import { chatImage, type Storage } from './storage.ts'
import { generate } from './providers.ts'
import { seed } from './seed.ts'
import { providers, efforts, modes, type Provider } from '../src/domain/capabilities.ts'
import type { Chat, State } from '../src/domain/state.ts'

const body = z.object({
  characterId: z.string(),
  provider: z.enum(providers),
  model: z.string(),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().min(1).max(16384).optional(),
  thinkingMode: z.enum(['auto', 'off', 'on', 'budget', 'twoPass', ...efforts]).default('auto'),
  budget: z.number().int().min(1).max(8192).default(1024),
  name: z.string().trim().min(1).max(64),
  persona: z.string().max(1500).default(''),
  messages: z
    .array(
      z.object({
        role: z.enum(['assistant', 'user']),
        text: z.string().max(32000),
        images: z.array(z.string().max(1500000).startsWith('data:image/webp;base64,')).max(4).optional()
      })
    )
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
  const status = providers.map((provider: Provider) => ({
    provider,
    ready: provider === 'Ollama' ? catalog.Ollama.length > 0 || !!db.get('version') : !!db.get('key/' + provider)
  }))
  const models = providers.flatMap((provider) =>
    catalog[provider].map((m) => ({
      provider,
      id: m.id,
      modes: modes(m),
      contextLength: m.contextLength,
      supportsVision: m.supportsVision,
      supportsThinking: m.supportsThinking,
      maxCompletion: m.maxCompletion
    }))
  )
  return { providers: status, models }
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
  app.get('/api/guest/catalog', (_, res) => res.json({ characters: publicCards(res.locals.state), ...available(db) }))
  app.get('/api/guest/portrait', (req, res) => {
    const avatar = (res.locals.state as State).characters.find((c) => c.id === req.query.id)?.avatar
    if (!avatar?.startsWith('/media/')) return res.sendStatus(404)
    res.type('png').send(db.image(avatar))
  })
  // Solo images are returned to this browser only. No server media ID, path or shared cache.
  app.post('/api/guest/upload', async (req, res) => {
    const image = await chatImage(req.body)
    res.json({ file: 'data:image/webp;base64,' + image.toString('base64') })
  })
  app.post('/api/guest/generate', async (req, res) => {
    const input = body.parse({ ...req.body, thinkingMode: req.body?.thinkingMode ?? req.body?.mode })
    const catalog = available(db)
    if (!catalog.providers.some((p) => p.provider === input.provider && p.ready))
      return res.status(403).json({ error: 'notConfigured' })
    const card = publicCards(res.locals.state).find((c) => c.id === input.characterId)
    const model = catalog.models.find((m) => m.id === input.model && m.provider === input.provider)
    if (
      !card ||
      !model ||
      (input.thinkingMode === 'twoPass' ? model.supportsThinking : !model.modes.includes(input.thinkingMode)) ||
      input.messages.at(-1)?.role !== 'user'
    )
      return res.status(400).json({ error: 'invalid' })
    if (active.size >= 4) return res.status(429).json({ error: 'busy' })
    // Construct a dedicated scene from the public projection. Never expand host templates, personas or private lore.
    const state = seed()
    state.helper = res.locals.state.helper
    state.caption = res.locals.state.caption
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
      mode: input.thinkingMode === 'twoPass' ? 'auto' : input.thinkingMode,
      stepped: input.thinkingMode === 'twoPass',
      temperature: input.temperature,
      maxTokens: input.maxTokens,
      budget: input.budget,
      messages: input.messages.map((m, i) => ({ ...m, id: String(i) }))
    }
    const images = new Map<string, Buffer>()
    let imageCount = 0
    for (const msg of chat.messages) {
      if (!msg.images?.length) continue
      if (msg.role !== 'user' || (imageCount += msg.images.length) > 12)
        return res.status(400).json({ error: 'invalid' })
      for (const src of msg.images) {
        const bytes = Buffer.from(src.slice('data:image/webp;base64,'.length), 'base64')
        images.set(src, await chatImage(bytes))
      }
    }
    if (active.size >= 4) return res.status(429).json({ error: 'busy' })
    if (res.destroyed) return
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
      await generate(
        db,
        state,
        chat,
        ac.signal,
        (type, data) => {
          if (type === 'delta' || type === 'thought_delta' || type === 'meta') emit(type, data)
        },
        undefined,
        (src) => images.get(src)!
      )
      emit('done', true)
    } catch (e) {
      emit(
        'error',
        e instanceof Error && ['overflow', 'noVision', 'needHelper'].includes(e.message) ? e.message : 'providerError'
      )
    } finally {
      active.delete(ac)
      res.end()
    }
  })
}
