import { mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openProject } from '../../src/document/store.ts'
import { launch, type Running, startApp } from '../helpers/app.ts'

describe('with a project', () => {
  let a: Running
  beforeAll(async () => void (a = await startApp('playful')))
  afterAll(() => a.close())

  test('opens a project and shows its name', async () => {
    const { name } = await a.saved()
    expect(await a.page.innerText('.title')).toContain(name)
    await expect.poll(() => a.page.title()).toBe(name)
  })
  test('serves project files and system fonts, nothing else', async () => {
    const { fonts } = await a.saved(), outside = mkdtempSync(join(tmpdir(), 'outside-'))
    writeFileSync(join(outside, 'secret.txt'), 'secret')
    symlinkSync(join(outside, 'secret.txt'), join(a.dir, 'assets', 'link.txt'))
    const ask = (route: string, path: string) => a.page.evaluate(async ([r, p]) => {
      const x = await fetch(`/${r}?path=${encodeURIComponent(p!)}`)
      return { status: x.status, stamp: Number(x.headers.get('x-stamp')), size: (await x.arrayBuffer()).byteLength }
    }, [route, path])
    const font = await ask('file', join(a.dir, Object.values(fonts)[0]!))
    expect(font.status).toBe(200)
    expect(font.stamp).toBeGreaterThan(0)
    expect(font.size).toBeGreaterThan(1000)
    expect((await ask('file', '/System/Library/Fonts/SFNS.ttf')).status).toBe(200)
    expect((await ask('file', join(a.dir, 'assets', 'none.png'))).status).toBe(404)
    for (const path of ['/etc/hosts', join(a.dir, '../../../etc/hosts'), join(outside, 'secret.txt'), join(a.dir, 'assets/link.txt'), '/System/Library/Fonts/../../../etc/hosts']) expect((await ask('file', path)).status, path).toBe(403)
    expect((await ask('list', join(a.dir, 'assets'))).status).toBe(200)
    expect((await ask('list', '/Users')).status).toBe(403)
  })
  test('the window cannot reach Node or other sites', async () => {
    expect(await a.page.evaluate('[typeof require, typeof process, typeof module].join()')).toBe('undefined,undefined,undefined')
    expect(await a.page.evaluate(() => fetch('https://example.com').then(() => 'reached', () => 'refused'))).toBe('refused')
  })
  test('remembers panel sizes', async () => {
    const edge = (await a.page.locator('.edge-lib').boundingBox())!, width = () => a.page.locator('.lib').evaluate((x) => x.getBoundingClientRect().width)
    const before = await width()
    await a.page.mouse.move(edge.x + edge.width / 2, edge.y + 200)
    await a.page.mouse.down()
    await a.page.mouse.move(edge.x + edge.width / 2 + 40, edge.y + 200, { steps: 4 })
    await a.page.mouse.up()
    expect(await width()).toBeCloseTo(before + 40, 0)
    await a.page.reload()
    await a.page.waitForSelector('.win')
    expect(await width()).toBeCloseTo(before + 40, 0)
  })
  test('the window cannot be led to another page', async () => { // last: the test driver keeps waiting for the refused page
    await a.page.evaluate(() => void (location.href = 'https://example.com'))
    await new Promise((r) => setTimeout(r, 300))
    expect(await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.getURL())).toMatch(/^app:\/\/bundle\//)
  })
})

test('without a project it offers New and Open, and New makes a project', async () => {
  const a = await launch(null)
  try {
    expect(await a.page.innerText('.start')).toMatch(/New project[\s\S]*Open/)
    const dir = join(realpathSync(mkdtempSync(join(tmpdir(), 'tweenhand-new-'))), 'Launch')
    await a.app.evaluate(({ dialog }, dir) => void (dialog.showSaveDialog = (async () => ({ canceled: false, filePath: dir })) as never), dir)
    await a.page.getByLabel('Name').fill('Launch film')
    await a.page.getByRole('button', { name: 'Create' }).click()
    await a.page.waitForSelector('.win')
    const p = await openProject(dir)
    expect(p).toMatchObject({ name: 'Launch film', width: 1920, height: 1080, fps: 60 })
    expect(p.scenes).toHaveLength(1)
  } finally {
    await a.close()
  }
})
