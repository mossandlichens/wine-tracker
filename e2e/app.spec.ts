import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'

const PORT = 3100
const URL_ = `http://localhost:${PORT}/wine-tracker/`
const PASSWORD = 'a long enough password'
let server: ChildProcess
let ownerLink = ''
let mailServer: Server
let mails: string[] = []
let serverLog = ''

// Just enough of a mail server to receive what the app sends.
function startMailServer(): Promise<number> {
  mails = []
  mailServer = createServer((socket) => {
    let data = ''
    let inMessage = false
    socket.write('220 test\r\n')
    socket.on('data', (chunk) => {
      data += chunk
      for (;;) {
        const end = data.indexOf(inMessage ? '\r\n.\r\n' : '\r\n')
        if (end < 0) return
        const part = data.slice(0, end)
        data = data.slice(end + (inMessage ? 5 : 2))
        if (inMessage) mails.push(part.replaceAll('=\r\n', '').replaceAll('=3D', '='))
        const starts = !inMessage && part === 'DATA'
        inMessage = starts
        socket.write(starts ? '354 go on\r\n' : part === 'QUIT' ? '221 bye\r\n' : '250 ok\r\n')
      }
    })
    socket.on('error', () => {})
  })
  return new Promise((resolve) => mailServer.listen(0, '127.0.0.1', () => resolve((mailServer.address() as { port: number }).port)))
}

// A fresh server and database for each test, run the way the Docker image runs it.
test.beforeEach(async () => {
  const mailPort = await startMailServer()
  server = spawn(process.execPath, ['server/main.ts'], {
    env: { ...process.env, PORT: String(PORT), PUBLIC_URL: URL_, DATA_DIR: mkdtempSync(join(tmpdir(), 'wt-e2e-')), SMTP_HOST: '127.0.0.1', SMTP_PORT: String(mailPort), SMTP_USER: '', MAIL_FROM: 'Wine Tracker <wine@example.com>' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  serverLog = ''
  await new Promise<void>((resolve, reject) => {
    server.on('exit', () => reject(new Error(`The server stopped:\n${serverLog}`)))
    server.stdout!.on('data', (chunk) => {
      serverLog += chunk
      ownerLink = /http\S+#\/link\/\S+/.exec(serverLog)?.[0] ?? ownerLink
      if (serverLog.includes('Server listening')) resolve()
    })
  })
})
test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus) console.log(serverLog)
  const stopped = new Promise((r) => server.once('exit', r))
  server.kill()
  await stopped
  mailServer.close()
})

async function createAccount(page: Page, link: string, name: string, email: string) {
  await page.goto(link)
  await page.getByLabel('Your name').fill(name)
  const address = page.getByLabel('Email address')
  if (await address.isEditable()) await address.fill(email)
  await expect(address).toHaveValue(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('heading', { name: 'Tasting notes' })).toBeVisible()
}
const choose = (page: Page, group: string, option: string) =>
  page.getByRole('group', { name: group, exact: true }).getByRole('button', { name: option, exact: true }).click()
const saved = (page: Page) => expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible()
async function addNote(page: Page, name: string) {
  await page.getByRole('button', { name: 'Add a tasting note' }).click()
  await page.getByLabel('Name', { exact: true }).fill(name)
  await saved(page)
}

test('write a full note, reopen it, find it, change it and delete it', async ({ page }) => {
  await createAccount(page, ownerLink, 'Ranjith', 'owner@example.com')
  await page.getByRole('button', { name: 'Add a tasting note' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Rías Baixas')
  await choose(page, 'Type', 'White')
  await page.getByLabel('Country').fill('Spain')
  await page.getByLabel('Grapes').fill('Albariño')
  await page.getByLabel('Grapes').press('Enter')
  await page.getByLabel('Vintage').fill('2024')
  await page.screenshot({ path: 'test-results/1-wine.png' })
  await page.getByRole('button', { name: 'Next: Look' }).click()
  await choose(page, 'Clarity', 'Clear')
  await choose(page, 'Colour', 'Lemon-green')
  await page.screenshot({ path: 'test-results/2-look.png' })
  await page.getByRole('button', { name: 'Next: Nose' }).click()
  await choose(page, 'Intensity', 'Medium(+)')
  await page.getByLabel('Primary aromas').fill('peach, lime')
  await page.getByLabel('My comments').fill('Smells like the sea')
  await page.getByRole('button', { name: 'Next: Palate' }).click()
  await expect(page.getByRole('group', { name: 'Mousse' })).toHaveCount(0)
  await choose(page, 'Acidity', 'High')
  await page.screenshot({ path: 'test-results/3-palate.png' })
  await page.getByRole('button', { name: 'Next: Conclusion' }).click()
  await choose(page, 'Quality level', 'Very good')
  await page.getByLabel('Why this quality level?').fill('Good balance')
  await saved(page)
  await page.screenshot({ path: 'test-results/4-conclusion.png' })
  await page.getByRole('link', { name: 'Finish note' }).click()
  await addNote(page, 'Rioja')
  await page.getByRole('link', { name: 'All notes' }).click()

  await page.reload()
  await expect(page.getByText('2 notes, newest first')).toBeVisible()
  await page.screenshot({ path: 'test-results/5-list.png' })
  await page.getByLabel('Search all notes').fill('rias SEA')
  await expect(page.getByText('1 note, newest first')).toBeVisible()
  await page.getByLabel('Search all notes').fill('')
  await page.getByLabel('Grape').selectOption('Albariño')
  await expect(page.getByText('1 note, newest first')).toBeVisible()
  await page.getByRole('link', { name: /Rías Baixas/ }).click()
  await expect(page.getByRole('button', { name: 'White' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Nose' }).first().click()
  await expect(page.getByLabel('My comments')).toHaveValue('Smells like the sea')

  await page.getByRole('button', { name: 'Conclusion', exact: true }).click()
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Delete this note' }).click()
  await expect(page.getByText('No notes match.')).toBeVisible()
  await page.getByRole('button', { name: 'Clear search' }).click()
  await expect(page.getByText('1 note, newest first')).toBeVisible()
})

test('create an account by email, choose a new password, and lose access when removed', async ({ page, browser }) => {
  await createAccount(page, ownerLink, 'Ranjith', 'owner@example.com')
  await addNote(page, 'Owner wine')
  await page.getByRole('link', { name: 'All notes' }).click()
  await page.getByRole('link', { name: 'Account' }).click()

  const other = await browser.newContext()
  const guest = await other.newPage()
  const requested: string[] = []
  guest.on('request', (r) => requested.push(r.url()))
  const askForLink = async (from: string, title: string) => {
    await guest.getByRole('link', { name: from }).click()
    await expect(guest.getByRole('heading', { name: title })).toBeVisible()
    await guest.getByLabel('Email address').fill('asha@example.com')
    await guest.screenshot({ path: `test-results/8-${title}.png` })
    const before = mails.length
    await guest.getByRole('button', { name: 'Send me the link' }).click()
    await expect(guest.getByRole('heading', { name: 'Check your email' })).toBeVisible()
    await guest.screenshot({ path: 'test-results/9-check-email.png' })
    await expect.poll(() => mails.length).toBe(before + 1)
    expect(mails.at(-1)).toContain('To: asha@example.com')
    return /http\S+#\/link\/\S+/.exec(mails.at(-1)!)![0]
  }
  await guest.goto(URL_)
  await expect(guest.getByRole('button', { name: 'Sign in' })).toBeVisible()
  expect(requested.filter((u) => u.includes('/members/'))).toEqual([])
  await guest.screenshot({ path: 'test-results/7-sign-in.png' })
  const link = await askForLink('Create account', 'Create your account')
  await guest.goto(link)
  await expect(guest.getByLabel('Email address')).toHaveValue('asha@example.com')
  await guest.screenshot({ path: 'test-results/10-finish-account.png' })
  await createAccount(guest, link, 'Asha', 'asha@example.com')
  await expect(guest.getByText('No tasting notes yet')).toBeVisible()
  await guest.getByRole('link', { name: 'Account' }).click()
  await expect(guest.getByRole('heading', { name: 'Members' })).toHaveCount(0)
  await guest.getByRole('button', { name: 'Sign out' }).click()
  await guest.goto(await askForLink('Forgotten your password?', 'Choose a new password'))
  await guest.getByLabel('Password').fill('a different long password')
  await guest.getByRole('button', { name: 'Save password' }).click()
  await expect(guest.getByText('No tasting notes yet')).toBeVisible()

  await page.reload()
  await expect(page.getByRole('button', { name: 'Remove access' })).toBeVisible()
  await page.screenshot({ path: 'test-results/6-members.png' })
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Remove access' }).click()
  await expect(page.getByText('(no access)')).toBeVisible()
  await guest.reload()
  await expect(guest.getByRole('button', { name: 'Sign in' })).toBeVisible()
  await other.close()
})

test('a lost connection does not lose the note', async ({ page, context }) => {
  await createAccount(page, ownerLink, 'Ranjith', 'owner@example.com')
  await addNote(page, 'Barolo')
  await context.setOffline(true)
  await page.getByLabel('My comments').fill('Written in a cellar')
  await expect(page.getByText('Kept on this device')).toBeVisible()
  await context.setOffline(false)
  await saved(page)
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await expect(page.getByLabel('My comments')).toHaveValue('Written in a cellar')
})

test('export as zip, delete, restore, and sign out and in again', async ({ page }) => {
  await createAccount(page, ownerLink, 'Ranjith', 'owner@example.com')
  await addNote(page, 'Chablis')
  await page.getByRole('link', { name: 'All notes' }).click()
  await page.getByRole('link', { name: 'Account' }).click()
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export as zip' }).click()
  const file = await (await downloading).path()
  const files = unzipSync(readFileSync(file))
  const [textFile] = Object.keys(files).filter((name) => /^notes\/\d{4}-\d\d-\d\d Chablis\.txt$/.test(name))
  expect(strFromU8(files[textFile!]!)).toContain('Chablis')
  await page.screenshot({ path: 'test-results/11-export.png' })

  await page.getByRole('link', { name: 'All notes' }).click()
  await page.getByRole('link', { name: /Chablis/ }).click()
  await page.getByRole('button', { name: 'Conclusion' }).click()
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Delete this note' }).click()
  await expect(page.getByText('No tasting notes yet')).toBeVisible()
  await page.getByRole('link', { name: 'Account' }).click()
  await page.getByLabel('Restore from file').setInputFiles({ name: 'notes.zip', mimeType: 'application/zip', buffer: readFileSync(file) })
  await expect(page.getByText('1 note restored')).toBeVisible()

  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { name: 'Wine Tracker' })).toBeVisible()
  await page.getByLabel('Email address').fill('owner@example.com')
  await page.getByLabel('Password').fill('wrong password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toHaveText('The email address or password is not right.')
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('link', { name: 'All notes' }).click()
  await expect(page.getByRole('link', { name: /Chablis/ })).toBeVisible()
})
