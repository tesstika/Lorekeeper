import { chromium } from 'playwright'
import { Storage } from '../build/server/storage.js'
import { appFor } from '../build/server/main.js'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import assert from 'node:assert/strict'
const dir = mkdtempSync(join(tmpdir(), 'lk-mobile-'))
const db = new Storage(dir),
  s = appFor(db, 'private-test').listen(0, '127.0.0.1')
await once(s, 'listening')
const domain = process.env.TEST_POLLING ? 'lk.trycloudflare.com' : 'lorekeeper.test'
const url = 'http://' + domain + ':' + s.address().port
const native = globalThis.fetch
globalThis.fetch = async () => Response.json({ models: [], version: 'test' })
const browser = await chromium.launch({
  args: ['--host-resolver-rules=MAP ' + domain + ' 127.0.0.1', '--no-proxy-server']
})
try {
  const page = async () =>
    browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, reducedMotion: 'reduce' })
  const host = await page(),
    guest = await page()
  const errors = []
  for (const p of [host, guest]) {
    p.on('pageerror', (e) => errors.push(String(e)))
    p.setDefaultTimeout(5000)
  }
  await host.goto(url + '/#owner=private-test')
  await host.locator('.reading header button').first().click()
  await host.locator('.lobbyNav').click()
  await host.locator('[data-action=forge-lobby]').click()
  await host.locator('.forgeSetup input').first().fill('The lake')
  await host.locator('.modalFoot .primary').click()
  const code = await host.locator('.inviteChip').innerText()
  await host.locator('.inviteChip').click()
  await host.getByText('Copied', { exact: true }).waitFor()
  const info = await host.evaluate(() => ({
    secure: isSecureContext,
    randomUUID: typeof crypto.randomUUID,
    clipboard: typeof navigator.clipboard
  }))
  console.log('HTTP host', info)
  assert.equal(info.secure, false)
  await host.evaluate(() => {
    document.execCommand = () => {
      throw Error('Clipboard disabled')
    }
  })
  await host.locator('.inviteChip').click()
  assert.equal(await host.locator('[role=dialog] input').inputValue(), url + '/lobby/' + code)
  await host.locator('.modalFoot .primary').click()
  await guest.goto(url)
  await guest.locator('.joinCode input').fill(code.toLowerCase())
  await guest.locator('.joinCode button').click()
  await guest.locator('.gatePanel form input').first().fill('Lena')
  await guest.locator('.gatePanel form .primary').click()
  await guest.waitForSelector('.composer')
  await host.getByTitle('Scene cast').click()
  await host.waitForSelector('[data-seat=Lena] .online')
  await host.getByText('Regenerate code').click()
  await host.locator('.sceneDecision .primary').click()
  await guest.waitForFunction((old) => !location.pathname.endsWith(old), code)
  await guest.locator('.composer textarea').fill('The water is still.')
  await guest.locator('.tools .primary').click()
  await host.getByText('The water is still.').waitFor()
  console.log('Join by lowercase code, clipboard fallback, rotation and post-rotation message passed')
  await host.getByTitle('Remove guest').click()
  await host.locator('.sceneDecision .danger').click()
  await guest.getByText('You have left this lobby.').waitFor()
  await host.keyboard.press('Escape')
  await host.locator('.reading header button').first().click()
  await host.locator('[data-nav=settings]').click()
  await host.locator('.ownerCopy').click()
  assert.match(await host.locator('[role=dialog] input').inputValue(), /#owner=private-test$/)
  assert.equal(await host.locator('body > textarea').count(), 0)
  await host.keyboard.press('Escape')
  console.log('Kick and themed copy fallback passed. Errors:', errors)
  assert.deepEqual(errors, [])
} finally {
  globalThis.fetch = native
  await browser.close()
  s.closeAllConnections()
  s.close()
  db.db.close()
  rmSync(dir, { recursive: true, force: true })
}
