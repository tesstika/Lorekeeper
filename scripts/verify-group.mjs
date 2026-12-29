import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { Storage } from '../build/server/storage.js'
import { appFor } from '../build/server/main.js'
import { labels } from '../src/i18n.ts'

// WebGL initialization and finite transitions can run slowly on software-rendered Gecko.
export async function ambientTimers(page, name) {
  const count = () =>
    page.evaluate(
      (name === 'camoufox' ? 'mw:' : '') +
        '(()=>{let n=0;for(let t=window.AnimeJS[0].engine._head;t&&n<100;t=t._next)n++;return n})()'
    )
  const deadline = Date.now() + 4500
  let previous = await count()
  do {
    await page.waitForTimeout(150)
    const current = await count()
    if (previous === 4 && current === 4) return current
    previous = current
  } while (Date.now() < deadline)
  assert.fail('Expected four ambient timers to settle, last count ' + previous)
}

async function rollDie(page, die) {
  await page.locator('.diceButton').click()
  await page.locator('.dieTypes [data-die=' + die + ']').click()
  await page
    .locator('.checkTypes button')
    .nth(die === 'd20' ? 1 : 2)
    .click()
  await page.locator('[data-action=roll]').click()
  await page.locator('.diceTray').waitFor({ state: 'detached' })
}

export async function verifyGroup(browser, name, out, verifyDrawer) {
  const dir = mkdtempSync(join(tmpdir(), 'lk-group-')),
    db = new Storage(dir)
  const server = appFor(db, 'test-owner').listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port
  const original = globalThis.fetch
  const errors = [],
    external = [],
    metrics = [],
    guestPaths = []
  const desktop = { width: 1440, height: 900 }
  const host = await browser.newPage({ viewport: desktop }),
    guest = await browser.newPage({ viewport: desktop })
  const record = { name, errors, external, metrics, guestPaths }
  for (const p of [host, guest]) {
    p.setDefaultTimeout(15000)
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
    p.on('pageerror', (e) => errors.push(String(e)))
    p.on('request', (req) => {
      const u = new URL(req.url())
      if (/^https?:/.test(u.protocol) && u.origin !== url) external.push(req.url())
      if (p === guest && u.pathname.startsWith('/api/')) guestPaths.push(u.pathname)
    })
    await p.addInitScript(() => {
      new MutationObserver((changes) => {
        for (const change of changes) {
          const c = change.target
          if (c instanceof HTMLCanvasElement && c.dataset.settled) {
            window.lastRoll = {
              frames: +c.dataset.frames,
              elapsed: +c.dataset.elapsed,
              dpr: c.width / c.clientWidth,
              settled: c.dataset.settled,
              adapter: c.dataset.adapter
            }
          }
        }
      }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-elapsed'] })
      window.frameRequests = 0
      const raf = window.requestAnimationFrame.bind(window)
      window.requestAnimationFrame = (cb) => {
        window.frameRequests++
        return raf(cb)
      }
    })
  }
  db.setKey('OpenRouter', 'test-key')
  let finish,
    requestRoll = false
  globalThis.fetch = async (input, init) => {
    if (input.endsWith('/tags')) return Response.json({ models: [] })
    if (input.endsWith('/version')) return Response.json({ version: 'test' })
    if (input === 'https://openrouter.ai/api/v1/chat/completions') {
      assert.equal(JSON.parse(init.body).model, 'anthropic/claude-sonnet-4.5')
      return new Response(
        new ReadableStream({
          start(controller) {
            const emit = (delta) =>
              controller.enqueue(new TextEncoder().encode('data: ' + JSON.stringify({ choices: [{ delta }] }) + '\n\n'))
            emit({ reasoning: 'The ink follows the tide. Let the map answer first.' })
            emit({ content: '*Seren tilts the lantern.' })
            finish = () => {
              emit({
                content:
                  ' Silver pools along the fold of the map.*\n\n> “Then we have until moonrise to find the last bridge.”'
              })
              if (requestRoll) {
                emit({ content: ' [[ro' })
                emit({ content: 'll:d20+2 | Perception]]' })
              }
              controller.close()
            }
          }
        })
      )
    }
    external.push(input)
    throw Error('Unexpected upstream')
  }
  const wait = (ms) => host.waitForTimeout(ms)
  async function check(p, scene, file) {
    await p.evaluate(() => document.fonts.ready)
    await wait(500)
    const row = await p.evaluate(() => ({
      width: innerWidth,
      lang: document.documentElement.lang,
      overflow: document.documentElement.scrollWidth - innerWidth,
      elements: [
        ...document.querySelectorAll(
          'main,.scroll,.timeline,aside,.modalBody,.groupSlot,.gatePanel,.groupSeat,.composer,.slotFields,.byline,.groupControls'
        )
      ]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.className),
      raw: document.querySelectorAll('select,input[type=checkbox]').length,
      radius: Math.max(
        ...Array.from(document.querySelectorAll('button'), (b) => parseFloat(getComputedStyle(b).borderRadius))
      ),
      dpr: document.querySelector('canvas').width / innerWidth
    }))
    metrics.push({ scene, ...row })
    if (file && name === 'chromium') await p.screenshot({ path: join(out, file + '.png') })
    assert.equal(row.overflow, 0)
    assert.deepEqual(row.elements, [])
    assert.equal(row.raw, 0)
    assert(row.radius <= 3)
    assert(row.dpr <= 2)
  }
  const click = (s) => host.locator(s).first().click()
  async function lang(l) {
    if ((await host.locator('html').getAttribute('lang')) === l) return
    const mobile = await host.evaluate(() => innerWidth < 1000)
    if (mobile) await click('.groupReading header button:first-child')
    await click('.foot .choice')
    await host.getByRole('option', { name: l === 'ru' ? 'Русский' : 'English' }).click()
    await host.waitForSelector('html[lang=' + l + ']')
    if (mobile) await host.keyboard.press('Escape')
  }
  try {
    console.log(name, 'group lobby')
    await host.goto(url + '/#owner=test-owner')
    await host.waitForSelector('article')
    await wait(1200)
    record.baseline = await ambientTimers(host, name)
    assert.equal(record.baseline, 4)
    await click('[data-nav=lobbies]')
    await click('[data-action=forge-lobby]')
    await host.locator('.forgeSetup input').first().fill('The Drowned Observatory')
    await host
      .locator('.forgeSetup textarea')
      .fill('*The bells of the lower city ring beneath the waves. A single lantern burns in the tower above the tide.*')
    await host.locator('.groupSlot input').first().fill('Follow the ink to the old bridge.')
    await host.locator('.groupSlot input').last().fill('Keep watch over the stairwell.')
    assert.equal(await host.locator('label[for=lobby-cover]').innerText(), 'Cover image')
    await host.locator('.coverField input').setInputFiles('public/0.webp')
    await host.waitForSelector('.coverField img')
    await host.mouse.move(2, 2)
    await check(host, 'forge', 'lobby-forge-1440')
    await click('.modalFoot .primary')
    await host.waitForSelector('.inviteChip')
    const code = await host.locator('.inviteChip').innerText()
    assert.match(code, /^[A-HJKMNP-Z2-9]{6}$/)
    await host.bringToFront()
    await click('.inviteChip')
    await host.getByText('Copied', { exact: true }).waitFor()
    await guest.goto(url + '/lobby/' + code)
    await guest.locator('.gatePanel input').first().fill('Alex')
    await guest.locator('.gatePanel input').nth(1).fill('Keeper of the tide')
    await guest.locator('.gatePanel input').nth(2).fill('they / them')
    await guest.locator('.joinBasics [name=description]').fill('A traveler who follows lost currents.')
    await guest.locator('.joinBasics [name=appearance]').fill('A blue cloak sewn with tiny stars.')
    await guest.locator('.joinLore summary').click()
    await guest.locator('.joinLore [name=notes]').fill('Never lose the silver chart.')
    await guest.locator('.joinLore summary').click()
    const invitation = guest.locator('.gatePanel .sideCaption')
    assert.equal(await invitation.textContent(), `Invitation · ${code} · 3 / 4 seats`)
    await guest.locator('.gateLang').click()
    assert.equal(await invitation.textContent(), `Приглашение · ${code} · Мест: 3 / 4`)
    await guest.locator('.gateLang').click()
    await check(guest, 'gate', 'lobby-guest-join-1440')
    assert.deepEqual(
      await guest
        .locator('.groupAvatars button')
        .evaluateAll((nodes) => nodes.map((el) => [el.offsetWidth, el.offsetHeight])),
      Array(4).fill([48, 48])
    )
    await guest.locator('.gatePanel .primary').click()
    await host.waitForSelector('[data-seat="Alex"] .online')
    await host.goto(url + '/lobby/' + code)
    await host.waitForSelector('[data-action=edit-lobby]')
    assert.equal(await host.locator('.groupSeat').count(), 4)
    assert.equal(await host.locator('[data-action=edit-persona]').count(), 2)
    assert.equal(await guest.locator('[data-action=edit-persona]').count(), 1)
    await guest.locator('[data-seat="Alex"] [data-action=edit-persona]').click()
    assert.equal(await guest.locator('.seatPersona .choice').count(), 0)
    assert.equal(await guest.locator('.seatPersona [name=notes]').inputValue(), 'Never lose the silver chart.')
    assert.equal(await guest.locator('.seatPersona textarea').count(), 6)
    assert(
      await guest
        .locator('.seatPersona textarea')
        .evaluateAll((nodes) => nodes.every((x) => getComputedStyle(x).resize === 'none'))
    )
    await guest.locator('.seatPersona input[name=title]').fill('Keeper of the tide and stars')
    // Both participants can have the same seat open. A title edit must preserve the newer pronouns.
    await click('[data-seat="Alex"] [data-action=edit-persona]')
    await host.locator('.seatPersona input[name=pronouns]').fill('they/them')
    await click('.seatPersona .primary')
    await guest
      .locator('[data-seat="Alex"] .seatText')
      .getByText(/they\/them/)
      .waitFor()
    await guest.locator('.seatPersona .primary').click()
    await host.getByText('Keeper of the tide and stars').waitFor()
    assert.match(await host.locator('[data-seat="Alex"] .seatText').innerText(), /they\/them/)
    await click('[data-seat="Mira"] [data-action=edit-persona]')
    await click('.seatPersona [aria-label="Fill from Persona"]')
    await host.getByRole('option').filter({ hasText: 'Mira' }).click()
    assert.equal(await host.locator('.seatPersona input[name=name]').inputValue(), 'Mira')
    await host.locator('.seatPersona input[name=title]').fill('Cartographer of the tides')
    await host.mouse.move(2, 2)
    await check(host, 'persona', 'lobby-edit-persona-1440')
    await click('.seatPersona .primary')
    await guest.getByText('Cartographer of the tides').waitFor()
    await click('[data-seat="Seren Vale"] .seatEdit')
    await host.waitForSelector('.targetSlot')
    assert.equal(await host.locator('label[for=lobby-cover]').innerText(), 'Cover image')
    const addCharacter = host.locator('.forgeRoster .caption button')
    assert(await addCharacter.isDisabled())
    assert(
      await addCharacter.evaluate((el) => {
        const style = getComputedStyle(el)
        return Number(style.opacity) < 0.5 && style.cursor === 'not-allowed'
      })
    )
    await host.locator('.forgeSetup input').first().fill('The Drowned Observatory · II')
    await host.locator('.toast').waitFor({ state: 'detached' })
    await check(host, 'edit', 'lobby-edit-1440')
    await click('.modalFoot .primary')
    await guest.getByText('The Drowned Observatory · II', { exact: true }).waitFor()
    await guest.waitForSelector('.stageCover')
    await click('[data-action=edit-lobby]')
    await host.locator('.forgeSetup input').first().fill('The Drowned Observatory')
    await click('.modalFoot .primary')
    await guest.getByText('The Drowned Observatory', { exact: true }).waitFor()
    for (const [p, line] of [
      [host, 'I spread the chart across the stone. “Does anyone recognize this coast?”'],
      [guest, '“That is the old crossing.” I trace the faded outline of a bridge.']
    ]) {
      if (p === guest) {
        await p.locator('.tools input[type=file]').setInputFiles('public/1.webp')
        await p.waitForSelector('.composer .sceneImages img')
      }
      await p.locator('.composer textarea').fill(line)
      if (p === guest) await host.waitForSelector('[data-seat="Alex"] .shimmer')
      await p.locator('.tools .primary').click()
      await Promise.all([host, guest].map((page) => page.locator('article').filter({ hasText: line }).waitFor()))
    }
    await click('article .sceneImages button')
    await host.waitForSelector('.sceneLightbox img')
    await host.keyboard.press('Escape')
    await host.getByText('Queue', { exact: true }).click()
    await host.waitForSelector('.groupCast .twoPass')
    await click('[data-seat="Seren Vale"] .cue')
    await Promise.all([host, guest].map((p) => p.locator('article.live').filter({ hasText: 'Seren tilts' }).waitFor()))
    finish()
    for (const p of [host, guest]) {
      await p.locator('article:not(.live)').filter({ hasText: 'last bridge' }).waitFor()
      assert.doesNotMatch(await p.locator('.timeline').innerText(), /^0$/m)
      assert.match(await p.locator('.groupVeil').textContent(), /ink follows/)
    }
    assert.equal(await guest.locator('[data-action=preview],article.assistant [data-action=edit-message]').count(), 0)
    await guest.locator('article.user [data-action=edit-message]').click()
    await guest.waitForSelector('.editTurn')
    assert.equal(await guest.locator('.editTurn textarea').count(), 1)
    await guest.locator('.editTurn .ghost').click()
    await click('article.assistant [data-action=edit-message]')
    await host.waitForSelector('.editThought textarea')
    assert.equal(await host.locator('.editTurn textarea').count(), 2)
    await host.mouse.move(2, 2)
    await check(host, 'owner edit', 'lobby-edit-message-thinking-1440')
    await host.locator('.editThought textarea').fill('Let the tide reveal the missing bridge.')
    await click('.editTurn .primary')
    await guest.locator('.groupVeil').filter({ hasText: 'missing bridge' }).waitFor()
    await click('.groupReading header [data-action=preview]')
    await host.waitForSelector('.promptColumns')
    await host.mouse.move(2, 2)
    assert.match(await host.locator('.promptColumns').innerText(), /Current room: Main hall/)
    assert.doesNotMatch(await host.locator('.promptColumns').innerText(), /Let the tide reveal/)
    assert.equal(await host.locator('.promptBudget output').count(), 4)
    await check(host, 'owner preview', 'lobby-prompt-preview-1440')
    await click('.promptTarget .choice')
    await host.getByRole('option', { name: 'Kael Thorn' }).click()
    await host.locator('.promptColumns').filter({ hasText: 'exclusively Kael Thorn' }).waitFor()
    await host.keyboard.press('Escape')
    await click('.groupCast [data-action=preview]')
    await host.waitForSelector('.promptColumns')
    await host.keyboard.press('Escape')
    record.streamed = true
    await guest.reload()
    await guest.locator('article').filter({ hasText: 'last bridge' }).waitFor()
    assert(guestPaths.every((path) => path.startsWith('/api/lobbies/' + code + '/')))
    await check(guest, 'guest')
    await host.mouse.move(2, 2)
    await wait(1100)
    for (const viewport of [desktop, { width: 768, height: 1024 }, { width: 390, height: 844 }]) {
      await host.setViewportSize(viewport)
      for (const l of ['en', 'ru']) {
        await lang(l)
        await check(
          host,
          'stage',
          viewport === desktop
            ? 'lobby-stage-host-1440' + (l === 'ru' ? '-ru' : '')
            : viewport.width === 390 && l === 'en'
              ? 'lobby-mobile-stage-390'
              : null
        )
        if (viewport.width === 390 && l === 'ru') {
          await click('.groupReading header [data-action=preview]')
          await host.waitForSelector('.promptColumns')
          await check(host, 'owner preview mobile ru')
          await host.keyboard.press('Escape')
          await click('article.assistant [data-action=edit-message]')
          await check(host, 'owner edit mobile ru')
          await host.keyboard.press('Escape')
        }
        if (viewport.width < 1200) {
          await host.getByTitle(labels[l].groupCast).click()
          await check(host, 'director', l === 'en' && viewport.width === 390 ? 'lobby-mobile-390' : null)
          if (viewport.width === 390 && l === 'en')
            record.castScroll = await verifyDrawer(host, name, '.groupControls [data-action=delete]')
          await host.keyboard.press('Escape')
        }
      }
    }
    await host.setViewportSize(desktop)
    await wait(550)
    await lang('en')
    await click('.roomStrip .addRoom')
    await host.mouse.move(2, 2)
    await check(host, 'add room', 'lobby-add-room-modal-1440')
    await host.locator('.roomSuggestions button').filter({ hasText: 'Kitchen' }).click()
    assert.equal(await host.locator('.roomEditor input').inputValue(), 'Kitchen')
    await host.locator('.roomEditor textarea').fill('Salt on the windows. A kettle sings softly on the stove.')
    await click('.roomEditor .primary')
    async function enter(page, title) {
      const tab = page.locator('.roomStrip .roomTab').filter({ hasText: title })
      await tab.click()
      await page.locator('.roomStrip [aria-pressed=true]').filter({ hasText: title }).waitFor()
    }
    await enter(guest, 'Kitchen')
    assert.equal(await guest.locator('article').count(), 0)
    await guest.locator('.composer textarea').fill('I leave the brass key beside the kettle.')
    await guest.locator('.tools .primary').click()
    await guest
      .locator('article')
      .filter({ hasText: /brass key/ })
      .waitFor()
    await host.waitForSelector('.roomStrip .unread')
    assert.doesNotMatch(await host.locator('.timeline').innerText(), /brass key/)
    await enter(guest, 'Main hall')
    await enter(host, 'Kitchen')
    assert.equal(await host.locator('.sceneResumed').count(), 0)
    await enter(host, 'Main hall')
    await enter(host, 'Kitchen')
    assert.equal(await host.locator('.sceneResumed').count(), 0)
    await host.locator('.composer textarea').fill('Steam curls around the key. “Someone was here before us.”')
    await click('.tools .primary')
    await host.waitForSelector('.sceneResumed')
    assert.equal(await host.locator('.sceneResumed').count(), 1)
    await enter(guest, 'Kitchen')
    await guest.waitForSelector('.sceneResumed')
    async function kitchenPreview(local) {
      const header = '.groupReading header [data-action=preview]'
      const inspector = '.groupCast [data-action=preview]'
      for (const selector of [header, inspector]) assert(await host.locator(selector).isVisible())
      assert.equal(await guest.locator('[data-action=preview]').count(), 0)
      await click(local ? inspector : header)
      await host.waitForSelector('.promptColumns')
      assert.match(await host.locator('.promptColumns').innerText(), /Current room: Kitchen\s+Salt on the windows/)
      assert.match(await host.locator('.promptColumns').innerText(), /brass key/)
      assert.doesNotMatch(await host.locator('.promptColumns').innerText(), /the old crossing/)
      assert.equal(await host.locator('.promptTarget .choice').innerText(), local ? 'Kael Thorn' : 'Seren Vale')
      if (local) assert.equal(await host.locator('.actorLocation').count(), 0)
      else assert.equal(await host.locator('.actorLocation').innerText(), 'Currently in Main hall')
      await check(host, local ? 'kitchen preview with AI' : 'kitchen preview without AI')
      await click('.promptTarget .choice')
      assert.equal(await host.getByRole('option').count(), 2)
      await host.getByRole('option', { name: local ? 'Seren Vale' : 'Kael Thorn' }).click()
      await host.waitForSelector('.promptColumns')
      assert.equal(await host.locator('.actorLocation').innerText(), 'Currently in Main hall')
      assert.match(await host.locator('.promptColumns').innerText(), /Current room: Kitchen/)
      await host.keyboard.press('Escape')
    }
    await kitchenPreview(false)
    await click('[data-seat="Kael Thorn"] .choice')
    await host.getByRole('option', { name: 'Kitchen' }).click()
    await host.waitForSelector('[data-seat="Kael Thorn"] .cue')
    await kitchenPreview(true)
    await click('[data-seat="Kael Thorn"] .choice')
    await host.getByRole('option', { name: 'Main hall' }).click()
    await host.waitForSelector('[data-seat="Kael Thorn"] .cue', { state: 'detached' })
    await click('[data-seat="Seren Vale"] .choice')
    await host.getByRole('option', { name: 'Kitchen' }).click()
    await host.waitForSelector('[data-seat="Seren Vale"] .cue')
    await host.mouse.move(2, 2)
    await host.locator('.roomList').scrollIntoViewIfNeeded()
    await check(host, 'rooms', 'lobby-rooms-divider-1440')
    await host.locator('.roomList .roomRow').filter({ hasText: 'Kitchen' }).locator('.icon').click()
    await host.mouse.move(2, 2)
    assert.deepEqual(await host.locator('.roomStats b').allTextContents(), ['3', '2'])
    await check(host, 'edit room', 'lobby-edit-room-modal-1440')
    await click('.roomEditor .ghost')
    await lang('ru')
    await check(host, 'rooms ru', 'lobby-rooms-divider-1440-ru')
    await lang('en')
    record.dice = []
    for (const die of ['d20', 'd100']) {
      const player = die === 'd20' ? host : guest
      await rollDie(player, die)
      const canvases = [host, guest].map((p) => p.locator('.diceTable canvas'))
      await Promise.all(canvases.map((c) => c.waitFor()))
      if (die === 'd20' && name === 'chromium') {
        await click('.diceButton')
        await host.waitForSelector('.diceTable canvas[data-settled]')
        await host.screenshot({ path: join(out, 'dice-3d-rolling-1440.png') })
        await host.keyboard.press('Escape')
      }
      await Promise.all(canvases.map((c) => c.waitFor({ state: 'detached' })))
      const cards = await Promise.all(
        [host, guest].map((p) => p.locator('.rollCard[data-die=' + die + ']').innerText())
      )
      assert.equal(cards[0], cards[1])
      const stats = await host.evaluate(() => window.lastRoll)
      assert(
        stats.frames > 1 && stats.dpr <= 2.01 && stats.adapter === 'true' && stats.elapsed >= 1450,
        JSON.stringify(stats)
      )
      const face =
        die === 'd20' ? Number(stats.settled) : stats.settled.split('+').reduce((n, x) => n + Number(x), 0) || 100
      assert.equal(Number(await host.locator('.rollCard[data-die=' + die + '] output').innerText()), face)
      record.dice.push({ die, ...stats, timers: await ambientTimers(host, name) })
    }
    requestRoll = true
    await click('[data-seat="Seren Vale"] .cue')
    await host.locator('article.live').filter({ hasText: 'Seren tilts' }).waitFor()
    finish()
    for (const page of [host, guest]) {
      await page.waitForSelector('article.assistant .rollCard[aria-busy=false]')
      assert.doesNotMatch(await page.locator('.timeline').innerText(), /\[\[roll:/)
    }
    requestRoll = false
    await host.mouse.move(2, 2)
    await check(host, 'dice cards', 'dice-card-chat-1440')
    await host.setViewportSize({ width: 768, height: 1024 })
    await check(host, 'room cards tablet')
    await lang('ru')
    await check(host, 'room cards tablet ru')
    await lang('en')
    await host.setViewportSize({ width: 390, height: 844 })
    await wait(450)
    await host.locator('article').last().scrollIntoViewIfNeeded()
    await check(host, 'rooms mobile', 'lobby-rooms-mobile-390')
    await lang('ru')
    await click('.diceButton')
    await check(host, 'room tray mobile ru')
    await click('.dieTypes [data-die=d6]')
    await click('[data-action=roll]')
    await host.waitForSelector('.diceTable canvas')
    assert.equal(await host.locator('.diceTray').count(), 0)
    await host.waitForSelector('.rollCard[data-die=d6][aria-busy=false]')
    await lang('en')
    await host.setViewportSize(desktop)
    await wait(550)
    await click('.groupControls [data-action=archive]')
    await check(host, 'archive', 'lobby-archive-modal-1440')
    await click('.sceneDecision .primary')
    await guest.waitForSelector('.composer', { state: 'detached' })
    await host.waitForSelector('.groupControls [data-action=restore]')
    await click('.groupControls [data-action=delete]')
    await check(host, 'delete', 'lobby-delete-modal-1440')
    await click('.sceneDecision .ghost')
    await host.getByTitle('Lobbies', { exact: true }).click()
    await host.locator('.groupShelf .tabs').getByText('Archived', { exact: true }).click()
    await host.waitForSelector('.lobbyActions [data-action=restore]')
    await check(host, 'archived', 'lobby-directory-archived-1440')
    await click('.lobbyActions [data-action=restore]')
    await guest.waitForSelector('.composer')
    await host.locator('.groupShelf .tabs').getByText('All', { exact: true }).click()
    await host.waitForSelector('.groupLink .cover img')
    await check(host, 'directory', 'lobby-directory-1440')
    for (const theme of ['moss', 'velvet', 'abyssal', 'grimoire']) {
      await click('[data-nav=settings]')
      await click('[data-theme-pick=' + theme + ']')
      await click('[data-nav=lobbies]')
      await click('.groupLink')
      await host.waitForSelector('article')
      await host.mouse.move(2, 2)
      assert.equal(await host.locator('html').getAttribute('data-theme'), theme)
      await check(host, theme, theme === 'grimoire' ? 'dice-grimoire-1440' : null)
    }
    await guest.locator('.exitRoom').click()
    await guest.waitForSelector('[data-action=solo]')
    await check(guest, 'welcome', 'lobby-guest-welcome-1440')
    await guest.locator('[data-action=solo]').click()
    await guest.locator('.soloSetup input').first().fill('Alex')
    async function checkProviders(selector) {
      await guest.locator(selector + ' [aria-label="Provider"]').click()
      const options = guest.locator('.options [role=option]')
      assert.equal(await options.count(), 3)
      for (const provider of ['OpenRouter', 'UnoRouter', 'Ollama'])
        assert.equal(await options.filter({ hasText: provider }).count(), 1)
      await options.filter({ hasText: 'UnoRouter' }).click()
      assert.equal(await guest.locator(selector + ' .localHint').innerText(), 'Not configured by host')
      await guest.locator(selector + ' [aria-label="Provider"]').click()
      await guest.locator('.options [role=option]').filter({ hasText: 'OpenRouter' }).click()
    }
    await checkProviders('.soloSetup')
    await guest.locator('.soloSetup .primary').click()
    await checkProviders('.soloInspector')
    const inspector = guest.locator('.soloInspector')
    await inspector.getByRole('combobox', { name: 'Context budget' }).click()
    await guest.getByRole('option', { name: '32,768', exact: true }).click()
    assert.equal(await inspector.getByRole('combobox', { name: 'Preset' }).innerText(), 'Chiaroscuro')
    await inspector.locator('[data-action=edit-preset]').click()
    await guest.locator('.guestSampling input').first().fill('Charcoal')
    await guest.locator('.guestSampling .primary').click()
    await inspector.getByRole('combobox', { name: 'Preset' }).click()
    await guest.getByRole('option', { name: 'Chiaroscuro', exact: true }).click()
    await inspector.getByRole('combobox', { name: 'Preset' }).click()
    await guest.getByRole('option', { name: /New preset/ }).click()
    await guest.locator('.guestSampling input').first().fill('Midnight tides')
    await guest.locator('.guestSampling input[aria-label="Min P"]').press('ArrowRight')
    await guest
      .locator('.guestSampling textarea')
      .fill('Write in close third person. Let the sound of the sea carry through the scene.')
    await guest.mouse.move(2, 2)
    await check(guest, 'sampling', 'lobby-guest-solo-preset-modal-1440')
    await guest.locator('.guestSampling .primary').click()
    await inspector.locator('[data-action=edit-preset]').click()
    assert.match(await guest.locator('.guestSampling textarea').inputValue(), /close third person/)
    await guest.locator('.guestSampling .ghost').click()
    await inspector.locator('[data-action=edit-persona]').click()
    await guest.locator('.seatPersona [name=description]').fill('A traveler who follows lost currents.')
    await guest.locator('.seatPersona [name=speechStyle]').fill('Short sentences, a quiet voice.')
    await guest.locator('.seatPersona .groupAvatars button').last().click()
    await guest.locator('.seatPersona .primary').click()
    await inspector.getByRole('combobox', { name: 'Persona' }).click()
    await guest.getByRole('option', { name: /New persona/ }).click()
    await guest.locator('.seatPersona input[name=name]').fill('Rae')
    await guest.locator('.seatPersona .primary').click()
    await inspector.getByRole('combobox', { name: 'Persona' }).click()
    await guest.getByRole('option', { name: 'Alex', exact: true }).click()
    await guest.locator('.soloInspector [data-mode=high]').click()
    await guest.locator('.soloInspector input[aria-label=Temperature]').press('ArrowRight')
    const tokens = guest.locator('.soloInspector input[aria-label="Max tokens"]')
    assert.equal(await tokens.inputValue(), '2048')
    await tokens.press('ArrowRight')
    assert.equal(await tokens.inputValue(), '2112')
    await tokens.press('ArrowLeft')
    assert.equal(await tokens.inputValue(), '2048')
    await guest.locator('.tools input[type=file]').setInputFiles('public/2.webp')
    await guest.waitForSelector('.composer .sceneImages img')
    async function finishReply() {
      await guest.waitForSelector('.guestSolo article.live')
      await guest.locator('article.live').filter({ hasText: 'Seren tilts' }).waitFor()
      finish()
      await guest.locator('article:not(.live)').filter({ hasText: 'last bridge' }).waitFor()
    }
    await guest.locator('.guestSolo textarea').fill('“Show me where the map ends.”')
    await guest.locator('.tools .primary').click()
    await finishReply()
    await guest.locator('article.assistant .actions button').last().click()
    await guest.waitForSelector('.editTurn')
    assert.equal(await guest.locator('.editTurn textarea').count(), 1)
    assert.equal(await guest.locator('.editTurn .editThought').count(), 0)
    await guest.locator('.editTurn .ghost').click()
    await guest.locator('article.user .actions button').click()
    await guest.locator('.editTurn textarea').fill('I turn the map toward the lantern. “How much time do we have?”')
    await guest.locator('.editTurn .primary').click()
    await finishReply()
    await guest.mouse.move(2, 2)
    await rollDie(guest, 'd8')
    await guest.waitForSelector('.diceTable canvas')
    await guest.waitForSelector('.rollCard[data-die=d8][aria-busy=false]')
    await check(guest, 'solo', 'lobby-guest-solo-1440')
    await guest.locator('article .sceneImages button').click()
    await guest.waitForSelector('.sceneLightbox img')
    await guest.keyboard.press('Escape')
    await guest.setViewportSize({ width: 390, height: 844 })
    await check(guest, 'mobile solo')
    await guest.getByTitle('Inspector').click()
    await check(guest, 'mobile solo inspector')
    record.guestScroll = await verifyDrawer(guest, name, '.providerList > div:last-child')
    await inspector.locator('[data-action=edit-persona]').click()
    await check(guest, 'mobile persona')
    await guest.locator('.seatPersona .ghost').click()
    await inspector.locator('[data-action=edit-preset]').click()
    await check(guest, 'mobile preset')
    await guest.locator('.guestSampling .ghost').click()
    await guest.keyboard.press('Escape')
    await guest.setViewportSize(desktop)
    await guest.getByText('New solo chat').click()
    await guest.locator('.savedSolo .icon').click()
    await guest.locator('.sceneDecision .ghost').click()
    await guest.reload()
    await guest.locator('[data-action=solo]').click()
    await guest.locator('.savedSolo button').first().click()
    assert.equal(await inspector.getByRole('combobox', { name: 'Preset' }).innerText(), 'Midnight tides')
    assert.equal(await inspector.getByRole('combobox', { name: 'Context budget' }).innerText(), '32,768')
    await inspector.locator('[data-action=edit-persona]').click()
    assert.match(await guest.locator('.seatPersona [name=speechStyle]').inputValue(), /quiet voice/)
    await guest.locator('.seatPersona .ghost').click()
    await guest.getByText(/How much time/).waitFor()
    await guest.waitForSelector('.soloInspector [data-mode=high][aria-pressed=true]')
    assert.equal(await guest.locator('.soloInspector input[aria-label=Temperature]').inputValue(), '0.86')
    assert.equal(await guest.locator('.soloInspector input[aria-label="Max tokens"]').inputValue(), '2048')
    await guest.getByText('Switch to Group Lobby').click()
    await guest.waitForSelector('[data-action=solo]')
    assert(!guestPaths.includes('/api/state'))
    await click('[data-nav=settings]')
    await host.waitForSelector('.ownerCopy')
    await click('.sharing [role=switch]')
    await guest.locator('[data-action=solo]').waitFor({ state: 'detached' })
    await click('.sharing [role=switch]')
    await guest.waitForSelector('[data-action=solo]')
    await click('[data-nav=chronicles]')
    await wait(1400)
    await rollDie(host, 'd12')
    await host.waitForSelector('.diceTable canvas')
    await host.waitForSelector('.rollCard[data-die=d12][aria-busy=false]')
    record.after = await ambientTimers(host, name)
    assert.equal(record.after, record.baseline)
    await host.emulateMedia({ reducedMotion: 'reduce' })
    await host.reload()
    await click('[data-nav=lobbies]')
    await click('[data-action=forge-lobby]')
    await host.waitForSelector('.groupForge')
    await host.keyboard.press('Escape')
    await click('.groupLink')
    await host.waitForSelector('article')
    await wait(400)
    await rollDie(host, 'd4')
    await host.waitForSelector('.rollCard[data-die=d4][aria-busy=false]')
    assert.equal(await host.locator('.diceTable canvas').count(), 0)
    record.reduced = await host.evaluate(() => ({
      frames: window.frameRequests,
      rendered: Number(document.querySelector('canvas').dataset.frames || 0),
      animations: document.getAnimations().length
    }))
    assert.deepEqual(record.reduced, { frames: 0, rendered: 0, animations: 0 })
    await guest.goto(url + '/lobby/' + code)
    await guest.locator('.gatePanel input').first().fill('Alex')
    await guest.locator('.gatePanel .primary').click()
    await guest.waitForSelector('.composer')
    await host.getByTitle('Lobbies', { exact: true }).click()
    await click('.lobbyActions [data-action=delete]')
    await click('.sceneDecision .danger')
    await guest.waitForSelector('[data-action=solo]')
    await host.waitForSelector('.groupLink', { state: 'detached' })
    assert.deepEqual(external, [])
    assert.deepEqual(errors, [])
    console.log(name, 'lobby passed', metrics.length, record.baseline, record.after)
  } catch (e) {
    await host.screenshot({ path: join(out, 'debug-host-' + name + '.png') }).catch(() => {})
    console.log(errors)
    throw e
  } finally {
    globalThis.fetch = original
    await host.close()
    await guest.close()
    server.closeAllConnections()
    server.close()
    db.db.close()
    rmSync(dir, { recursive: true, force: true })
    writeFileSync(join(out, 'lobby-' + name + '.json'), JSON.stringify(record, null, 2))
  }
}
