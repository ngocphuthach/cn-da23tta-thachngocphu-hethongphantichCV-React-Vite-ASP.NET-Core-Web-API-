import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createServer } from 'node:net'
import test from 'node:test'

const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const enabled = existsSync(chromePath)

async function freePort() {
  const server = createServer()
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', (error) => error ? reject(error) : resolve()))
  const { port } = server.address()
  await new Promise((resolve) => server.close(resolve))
  return port
}

async function waitFor(check, description, timeoutMs = 12000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const value = await check()
      if (value) return value
    } catch { /* Wait for the server or browser endpoint. */ }
    await delay(100)
  }
  throw new Error(`Timed out waiting for ${description}`)
}

function createCdpClient(url) {
  const socket = new WebSocket(url)
  const pending = new Map()
  const listeners = new Map()
  let nextId = 0
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data)
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id)
      pending.delete(message.id)
      if (message.error) reject(new Error(message.error.message))
      else resolve(message.result)
    } else if (message.method) {
      for (const listener of listeners.get(message.method) || []) listener(message.params)
    }
  })
  const ready = new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', reject, { once: true })
  })
  return {
    ready,
    close: () => socket.close(),
    on: (method, listener) => {
      const current = listeners.get(method) || []
      listeners.set(method, [...current, listener])
    },
    send: async (method, params = {}) => {
      await ready
      const id = ++nextId
      const result = new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
      socket.send(JSON.stringify({ id, method, params }))
      return result
    },
  }
}

test('catalog edit updates the master-detail form and list after save', { skip: !enabled }, async (t) => {
  const profile = await mkdtemp(path.join(tmpdir(), 'career-compass-admin-ui-'))
  const port = await freePort()
  const targetBaseUrl = process.env.ADMIN_CATALOG_TEST_URL || `http://127.0.0.1:${port}`
  const viteCli = path.resolve('node_modules/vite/bin/vite.js')
  const preview = process.env.ADMIN_CATALOG_TEST_URL ? null : spawn(process.execPath, [viteCli, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: 'ignore' })
  let chrome
  let cdp
  try {
    await waitFor(async () => (await fetch(`${targetBaseUrl}/`)).ok, 'frontend server')
    chrome = spawn(chromePath, [
      '--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--remote-allow-origins=*', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
    ], { stdio: ['ignore', 'pipe', 'pipe'] })
    let chromeOutput = ''
    chrome.stderr.on('data', (chunk) => { chromeOutput += chunk.toString() })
    chrome.stdout.on('data', (chunk) => { chromeOutput += chunk.toString() })
    const debugPort = await waitFor(() => Number(chromeOutput.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1]), 'Chrome DevTools')
    const targets = await waitFor(async () => {
      const response = await fetch(`http://127.0.0.1:${debugPort}/json/list`)
      return response.json()
    }, 'Chrome page target')
    const page = targets.find((target) => target.type === 'page')
    assert.ok(page?.webSocketDebuggerUrl, 'Chrome should expose a page target')
    cdp = createCdpClient(page.webSocketDebuggerUrl)
    await cdp.ready
    await cdp.send('Page.enable')
    await cdp.send('Runtime.enable')
    const runtimeExceptions = []
    cdp.on('Runtime.exceptionThrown', (event) => runtimeExceptions.push(event.exceptionDetails?.text || 'Runtime exception'))
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `
      sessionStorage.setItem('careerCompassAdminAccessToken', 'ui-test-token');
      const originalFetch = window.fetch.bind(window);
      window.__catalogMock = {
        jobs: [{ jobPositionId: 17, code: 'backend-dotnet', name: 'Backend .NET', category: 'Phát triển', description: 'Mô tả ban đầu', isActive: true, rowVersion: 'AQID', skills: [], warnings: [] }],
        skills: [], groups: [], saved: 0
      };
      window.fetch = async (input, init = {}) => {
        const url = new URL(typeof input === 'string' ? input : input.url, location.href);
        const state = window.__catalogMock;
        const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
        if (url.pathname === '/api/admin/auth/me') return json({ userId: '00000000-0000-0000-0000-000000000017', email: 'admin@example.test', role: 'Admin' });
        if (url.pathname === '/api/admin/catalog/job-positions' && (!init.method || init.method === 'GET')) return json(state.jobs);
        if (url.pathname === '/api/admin/catalog/skills') return json(state.skills);
        if (url.pathname === '/api/admin/catalog/alternative-groups') return json(state.groups);
        if (url.pathname === '/api/admin/catalog/job-positions/17' && init.method === 'PUT') {
          const body = JSON.parse(init.body);
          state.jobs = state.jobs.map((job) => job.jobPositionId === 17 ? { ...job, ...body, rowVersion: 'BAUG' } : job);
          state.saved += 1;
          return json({ data: state.jobs[0] });
        }
        return originalFetch(input, init);
      };
    ` })
    await cdp.send('Page.navigate', { url: `${targetBaseUrl}/admin/catalog?tab=jobs` })
    const evaluate = async (expression) => {
      const result = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
      if (result.exceptionDetails) throw new Error('Browser interaction script failed')
      return result.result?.value
    }
    await waitFor(() => evaluate("document.querySelector('[data-testid=admin-catalog-page]')?.textContent.includes('Backend .NET')"), 'catalog page render')
    await evaluate("document.querySelector('button[aria-label=\"Sửa Backend .NET\"]').click()")
    const editorState = await evaluate(`(() => ({
      heading: document.querySelector('[data-testid=catalog-editor] h2')?.textContent,
      name: document.querySelector('[data-testid=job-name]')?.value,
      code: document.querySelector('[data-testid=job-code]')?.value,
      codeLocked: document.querySelector('[data-testid=job-code]')?.disabled
    }))()`)
    assert.equal(editorState.heading, 'Chỉnh sửa vị trí nghề')
    assert.equal(editorState.name, 'Backend .NET')
    assert.equal(editorState.code, 'backend-dotnet')
    assert.equal(editorState.codeLocked, true)
    await evaluate(`(() => {
      const input = document.querySelector('[data-testid=job-name]');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, 'Backend .NET cập nhật');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('[data-testid=catalog-editor] form button[type=submit]').click();
    })()`)
    await waitFor(() => evaluate("document.querySelector('[data-testid=admin-catalog-page]')?.textContent.includes('Backend .NET cập nhật') && window.__catalogMock.saved === 1"), 'saved list refresh')
    const finalState = await evaluate(`(() => ({
      nameInList: [...document.querySelectorAll('.admin-catalog-item strong')].some((item) => item.textContent === 'Backend .NET cập nhật'),
      success: document.querySelector('[role=status]')?.textContent,
      saved: window.__catalogMock.saved
    }))()`)
    assert.equal(finalState.nameInList, true)
    assert.equal(finalState.saved, 1)
    assert.match(finalState.success, /Đã lưu vị trí nghề/)
    assert.deepEqual(runtimeExceptions, [])
    t.diagnostic('Chrome headless xác nhận click Sửa → form có đúng dữ liệu và khóa mã → sửa tên → PUT mock → danh sách được tải lại.')
  } finally {
    cdp?.close()
    const chromeExit = chrome && new Promise((resolve) => chrome.once('exit', resolve))
    chrome?.kill()
    if (chromeExit) await Promise.race([chromeExit, delay(2500)])
    preview?.kill()
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try { await rm(profile, { recursive: true, force: true }); break } catch { await delay(250) }
    }
  }
})
