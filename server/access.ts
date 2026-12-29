import type { Express, Request } from 'express'
import { timingSafeEqual } from 'node:crypto'
import type { Storage } from './storage.ts'
export function cookie(req: Request, key: string) {
  return (
    req.headers.cookie
      ?.split(';')
      .map((x) => x.trim())
      .find((x) => x.startsWith(key + '='))
      ?.slice(key.length + 1) ?? ''
  )
}
function matches(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}
export function ownerAccess(app: Express, db: Storage, secret: string) {
  const owner = (req: Request) => matches(cookie(req, 'lk_owner'), db.ownerSession())
  app.post('/api/owner', (req, res) => {
    if (typeof req.body?.secret !== 'string' || !secret || !matches(req.body.secret, secret))
      return res.status(403).json({ error: 'invalid' })
    res.cookie('lk_owner', db.ownerSession(), { httpOnly: true, sameSite: 'strict', maxAge: 365 * 86400000 })
    res.json(true)
  })
  app.get('/api/owner', (req, res) => res.json(owner(req)))
  return owner
}
