import assert from 'node:assert/strict'
import { test } from 'node:test'
import { apply } from '../index.js'
import { saveState } from '../lib/store.js'

function makeHarness() {
  let record
  const routes = new Map()
  const handlers = new Map()
  const cleanups = []
  const credentials = {
    async readRecord(key) {
      assert.equal(key, 'completion-notify/settings')
      return record
    },
    async modifyRecord(key, mutate) {
      assert.equal(key, 'completion-notify/settings')
      const next = await mutate(record)
      if (next !== undefined) record = next
      return next
    },
  }
  const llm = {
    listProviders: () => [{ id: 'p', name: 'Provider P' }],
    async listModels(provider) {
      return [{ provider, id: 'm', name: 'Model M' }]
    },
    async prepareCall(config, signal, configure) {
      const controls = configure({ ...config }, { reasoning: { efforts: [{ id: 'low' }] } })
      return {
        config: { provider: config.provider, model: config.model, ...controls, maxTokens: config.maxTokens },
        async *stream() {
          yield { type: 'text-delta', text: '完成了测试任务' }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }
    },
  }
  const webServer = {
    register(route) {
      routes.set(route.path, route)
      return () => routes.delete(route.path)
    },
  }
  const ctx = {
    get(name, fallback) {
      if (name === 'credentials') return credentials
      if (name === 'llm') return llm
      if (name === 'sessionTitle') return { get: () => ({ text: '集成测试会话' }) }
      if (name === 'agents') return { get: () => ({ status: 'idle' }) }
      if (name === 'connection') return { requestRejection: () => undefined }
      if (name === 'webServer') return webServer
      return fallback
    },
    on(event, handler) {
      handlers.set(event, handler)
      return () => handlers.delete(event)
    },
    effect(fn) {
      const cleanup = fn()
      if (typeof cleanup === 'function') cleanups.push(cleanup)
      return () => {}
    },
    inject(deps, callback) {
      callback({
        get: ctx.get,
        on: ctx.on,
        effect: ctx.effect,
        webServer,
      })
    },
    logger: { info() {}, warn() {} },
    credentials,
    llm,
    webServer,
  }
  return {
    ctx,
    routes,
    handlers,
    llm,
    dispose() {
      for (const cleanup of cleanups.splice(0)) cleanup()
    },
  }
}

function makeSession() {
  const events = [
    { seq: 0, type: 'turn/start', data: { turn: 1 } },
    { seq: 1, type: 'user/message', data: { content: [{ type: 'text', text: '写一个测试' }], source: { kind: 'user' } } },
    { seq: 2, type: 'request/header', data: { header: { config: { provider: 'p', model: 'm' } }, reason: 'initial' } },
    { seq: 3, type: 'assistant/message', data: { turn: 1, step: 1, message: { content: [{ type: 'text', text: '测试已经写好了。' }] } } },
    { seq: 4, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
  ]
  return {
    session: {
      id: 'session-integration-1',
      seq: 5,
      header: { cwd: '/tmp/demo' },
      snapshotEvents: () => events,
    },
    event: events[4],
  }
}

function makeRequest(method, body) {
  const text = body === undefined ? '' : JSON.stringify(body)
  const chunks = text === '' ? [] : [Buffer.from(text, 'utf8')]
  return {
    method,
    headers: { host: '127.0.0.1:3080' },
    socket: { remoteAddress: '127.0.0.1' },
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield chunk
    },
  }
}

function invokeRoute(route, method, body) {
  return new Promise((resolve, reject) => {
    const req = makeRequest(method, body)
    const res = {
      headersSent: false,
      status: 0,
      payload: undefined,
      writeHead(status) {
        this.status = status
        this.headersSent = true
      },
      end(payload) {
        this.payload = payload === undefined ? undefined : JSON.parse(String(payload))
        resolve({ status: this.status, body: this.payload })
      },
    }
    Promise.resolve()
      .then(() => route.handler(req, res))
      .catch(reject)
  })
}

function waitForFetch(calls, count = 1, timeoutMs = 2_000) {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const check = () => {
      if (calls.length >= count) return resolve()
      if (Date.now() - started > timeoutMs) return reject(new Error('timed out waiting for fetch'))
      setTimeout(check, 10)
    }
    check()
  })
}

test('turn end sends an AI-summarized notification and the API saves/tests channels', async () => {
  const harness = makeHarness()
  const calls = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) })
    return new Response(JSON.stringify({ errcode: 0, errmsg: 'ok' }), { status: 200 })
  }
  try {
    apply(harness.ctx)
    await saveState(harness.ctx, {
      settings: { enabled: true, aiSummary: true, notifyOnFailure: false, idleOnly: false },
      channels: [{
        id: 'wecom-1',
        type: 'wecom',
        name: '测试群',
        enabled: true,
        values: { webhookUrl: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc', keyword: '' },
      }],
    })
    assert.ok(harness.routes.has('/api/completion-notify/state'))
    assert.ok(harness.routes.has('/api/completion-notify/save'))
    assert.ok(harness.routes.has('/api/completion-notify/test'))

    const stateResponse = await invokeRoute(harness.routes.get('/api/completion-notify/state'), 'GET')
    assert.equal(stateResponse.status, 200)
    assert.equal(stateResponse.body.ok, true)
    assert.equal(stateResponse.body.value.channels[0].values.webhookUrl, undefined)
    assert.equal(stateResponse.body.value.channels[0].secretSet.webhookUrl, true)

    const { session, event } = makeSession()
    const listener = harness.handlers.get('session/event')
    assert.equal(typeof listener, 'function')
    listener(session, event)
    await waitForFetch(calls, 1)
    const sent = calls[0]
    assert.equal(sent.url, 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc')
    assert.match(sent.body.text.content, /【任务完成】集成测试会话/)
    assert.match(sent.body.text.content, /完成了测试任务/)

    const afterPush = await invokeRoute(harness.routes.get('/api/completion-notify/state'), 'GET')
    assert.equal(afterPush.body.value.recent[0].contentSource, 'ai-summary')
    assert.equal(afterPush.body.value.recent[0].summaryStatus, 'ok')
    assert.deepEqual(afterPush.body.value.recent[0].summaryRoute, { provider: 'p', model: 'm' })
    assert.match(afterPush.body.value.recent[0].message, /完成了测试任务/)

    const modelsResponse = await invokeRoute(harness.routes.get('/api/completion-notify/models'), 'GET')
    assert.equal(modelsResponse.status, 200)
    assert.equal(modelsResponse.body.value.models[0].model, 'm')

    const saveResponse = await invokeRoute(harness.routes.get('/api/completion-notify/save'), 'POST', {
      settings: { enabled: true, aiSummary: false, notifyOnFailure: true, idleOnly: false },
      channels: [{
        id: 'wecom-1',
        type: 'wecom',
        name: '测试群改',
        enabled: true,
        values: { webhookUrl: '', keyword: '通知' },
      }],
    })
    assert.equal(saveResponse.status, 200)
    assert.equal(saveResponse.body.ok, true)
    assert.equal(saveResponse.body.value.settings.aiSummary, false)
    assert.equal(saveResponse.body.value.settings.notifyOnFailure, true)
    assert.equal(saveResponse.body.value.channels[0].name, '测试群改')
    assert.equal(saveResponse.body.value.channels[0].secretSet.webhookUrl, true)

    const beforeTest = calls.length
    const testResponse = await invokeRoute(harness.routes.get('/api/completion-notify/test'), 'POST', {
      channel: {
        id: 'wecom-1',
        type: 'wecom',
        name: '测试群改',
        enabled: true,
        values: { webhookUrl: '', keyword: '通知' },
      },
    })
    assert.equal(testResponse.status, 200)
    assert.equal(testResponse.body.ok, true)
    assert.equal(calls.length, beforeTest + 1)
    assert.match(calls[calls.length - 1].body.text.content, /【测试】任务完成推送/)
    const afterTest = await invokeRoute(harness.routes.get('/api/completion-notify/state'), 'GET')
    assert.equal(afterTest.body.value.recent[0].contentSource, 'test')
    assert.match(afterTest.body.value.recent[0].message, /【测试】任务完成推送/)

    const badSave = await invokeRoute(harness.routes.get('/api/completion-notify/save'), 'POST', {
      settings: {},
      channels: [{ type: 'wecom', name: '缺地址', values: {} }],
    })
    assert.equal(badSave.status, 400)
    assert.equal(badSave.body.ok, false)
  } finally {
    harness.dispose()
    globalThis.fetch = originalFetch
  }
})
