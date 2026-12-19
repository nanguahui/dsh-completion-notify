import assert from 'node:assert/strict'
import net from 'node:net'
import { createHmac } from 'node:crypto'
import { test } from 'node:test'
import {
  sendChannel,
  sendWithRetry,
  parseHeaderLines,
} from '../lib/channels.js'
import {
  saveState,
  loadState,
  sanitizeStateForUi,
  prepareChannel,
} from '../lib/store.js'
import { sendSmtpMail } from '../lib/smtp.js'
import {
  getTurnContext,
  prepareNotification,
  generateSummary,
  plainText,
} from '../lib/notify.js'

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

const message = {
  title: '【任务完成】测试会话',
  content: '完成了一件事',
  message: '【任务完成】测试会话\n完成了一件事\n时间：2026-12-19 20:00:00',
  session: '测试会话',
  sessionId: 'session-1',
  turn: 2,
  time: '2026-12-19 20:00:00',
  status: 'completed',
}

test('wecom sends text with keyword and checks errcode', async () => {
  let captured
  const fetchImpl = async (url, init) => {
    captured = { url, init, body: JSON.parse(init.body) }
    return jsonResponse({ errcode: 0, errmsg: 'ok' })
  }
  await sendChannel({
    type: 'wecom',
    name: '群',
    values: { webhookUrl: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc', keyword: '通知' },
  }, message, { fetchImpl })
  assert.equal(captured.url, 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc')
  assert.equal(captured.body.msgtype, 'text')
  assert.match(captured.body.text.content, /^通知\n/)
  assert.match(captured.body.text.content, /完成了一件事/)
})

test('dingtalk signs the webhook URL and keeps the body text', async () => {
  let captured
  const secret = 'SEC-test-secret'
  const fetchImpl = async (url, init) => {
    captured = { url, init, body: JSON.parse(init.body) }
    return jsonResponse({ errcode: 0, errmsg: 'ok' })
  }
  await sendChannel({
    type: 'dingtalk',
    name: '钉钉',
    values: { webhookUrl: 'https://oapi.dingtalk.com/robot/send?access_token=tok', secret, keyword: '' },
  }, message, { fetchImpl })
  const url = new URL(captured.url)
  assert.equal(url.searchParams.get('access_token'), 'tok')
  const timestamp = url.searchParams.get('timestamp')
  assert.ok(timestamp)
  const expected = createHmac('sha256', secret).update(`${timestamp}\n${secret}`).digest('base64')
  assert.equal(url.searchParams.get('sign'), expected)
  assert.equal(captured.body.msgtype, 'text')
  assert.match(captured.body.text.content, /完成了一件事/)
})

test('feishu signs the JSON payload', async () => {
  let captured
  const secret = 'feishu-secret'
  const fetchImpl = async (url, init) => {
    captured = { url, init, body: JSON.parse(init.body) }
    return jsonResponse({ code: 0, msg: 'success' })
  }
  await sendChannel({
    type: 'feishu',
    name: '飞书',
    values: { webhookUrl: 'https://open.feishu.cn/open-apis/bot/v2/hook/tok', secret, keyword: '' },
  }, message, { fetchImpl })
  assert.equal(captured.body.msg_type, 'text')
  assert.ok(captured.body.timestamp)
  const expected = createHmac('sha256', `${captured.body.timestamp}\n${secret}`).digest('base64')
  assert.equal(captured.body.sign, expected)
  assert.match(captured.body.content.text, /完成了一件事/)
})

test('generic webhook renders a JSON template with escaping', async () => {
  let captured
  const fetchImpl = async (url, init) => {
    captured = { url, init, body: JSON.parse(init.body) }
    return new Response('ok', { status: 200 })
  }
  await sendChannel({
    type: 'webhook',
    name: '自定义',
    values: {
      url: 'https://push.example.test/hook',
      method: 'POST',
      contentType: 'json',
      headersText: 'Authorization: Bearer abc\nX-Test: 1',
      bodyTemplate: '{"title":"{{title}}","content":"{{content}}","message":"{{message}}"}',
    },
  }, { ...message, content: '包含"引号"\n和换行' }, { fetchImpl })
  assert.equal(captured.url, 'https://push.example.test/hook')
  const requestHeaders = new Headers(captured.init.headers)
  assert.equal(requestHeaders.get('authorization'), 'Bearer abc')
  assert.equal(requestHeaders.get('x-test'), '1')
  assert.equal(requestHeaders.get('accept-encoding'), 'identity')
  assert.equal(captured.body.content, '包含"引号"\n和换行')
  assert.equal(captured.body.title, message.title)
  assert.equal(captured.body.message, message.message)
})

test('generic webhook GET puts an encoded template into the query string', async () => {
  let captured
  const fetchImpl = async (url, init) => {
    captured = { url, init }
    return new Response('ok', { status: 200 })
  }
  await sendChannel({
    type: 'webhook',
    name: 'Bark',
    values: {
      url: 'https://api.day.app/KEY/{{title}}',
      method: 'GET',
      contentType: 'text',
      headersText: '',
      bodyTemplate: 'title={{title}}&content={{content}}',
    },
  }, message, { fetchImpl })
  const url = new URL(captured.url)
  assert.match(url.pathname, /KEY\//)
  assert.equal(url.searchParams.get('title'), message.title)
  assert.equal(url.searchParams.get('content'), message.content)
})

test('retry retries a retryable failure and succeeds', async () => {
  let calls = 0
  const fetchImpl = async () => {
    calls += 1
    if (calls === 1) return new Response('busy', { status: 503 })
    return jsonResponse({ errcode: 0, errmsg: 'ok' })
  }
  const result = await sendWithRetry({
    type: 'wecom',
    name: '群',
    values: { webhookUrl: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc', keyword: '' },
  }, message, { attempts: 2, delays: [1, 1], fetchImpl })
  assert.equal(result.attempts, 2)
  assert.equal(calls, 2)
})

test('non-retryable API errors stop immediately', async () => {
  let calls = 0
  const fetchImpl = async () => {
    calls += 1
    return jsonResponse({ errcode: 93000, errmsg: 'invalid key' })
  }
  await assert.rejects(
    sendWithRetry({
      type: 'wecom',
      name: '群',
      values: { webhookUrl: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc', keyword: '' },
    }, message, { attempts: 3, delays: [1, 1], fetchImpl }),
    /企业微信返回错误/,
  )
  assert.equal(calls, 1)
})

test('parseHeaderLines rejects malformed lines', () => {
  assert.deepEqual(parseHeaderLines('A: 1\nX-B: two'), { A: '1', 'X-B': 'two' })
  assert.throws(() => parseHeaderLines('bad header'), /每行 Name: Value/)
})

function makeCredentialCtx() {
  let record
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
  const ctx = {
    get(name, fallback) {
      if (name === 'credentials') return credentials
      return fallback
    },
  }
  return { ctx, credentials }
}

test('store saves channels, redacts secrets, and keeps a blank secret', async () => {
  const { ctx } = makeCredentialCtx()
  const first = await saveState(ctx, {
    settings: { enabled: true, aiSummary: false },
    channels: [{
      id: 'c1',
      type: 'wecom',
      name: '工作群',
      enabled: true,
      values: { webhookUrl: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=secret', keyword: '通知' },
    }],
  })
  assert.equal(first.channels[0].values.webhookUrl, 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=secret')
  const ui = sanitizeStateForUi(first)
  assert.equal(ui.channels[0].values.webhookUrl, undefined)
  assert.equal(ui.channels[0].secretSet.webhookUrl, true)
  assert.equal(ui.channels[0].values.keyword, '通知')

  const second = await saveState(ctx, {
    settings: { enabled: false },
    channels: [{
      id: 'c1',
      type: 'wecom',
      name: '工作群',
      enabled: true,
      values: { webhookUrl: '', keyword: '新关键词' },
    }],
  })
  assert.equal(second.channels[0].values.webhookUrl, 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=secret')
  assert.equal(second.channels[0].values.keyword, '新关键词')
  assert.equal(second.settings.enabled, false)
  assert.equal(second.settings.aiSummary, true)

  const loaded = await loadState(ctx)
  assert.equal(loaded.channels.length, 1)
  assert.equal(loaded.channels[0].id, 'c1')
})

test('store validation rejects missing and bad values', () => {
  assert.throws(() => prepareChannel({ type: 'wecom', values: {} }, undefined), /未填写/)
  assert.throws(() => prepareChannel({
    type: 'webhook',
    values: { url: 'ftp://example.test', method: 'POST', contentType: 'json' },
  }, undefined), /只支持 http 或 https/)
  assert.throws(() => prepareChannel({
    type: 'email',
    values: {
      smtpHost: 'smtp.example.test', smtpPort: 465, secure: true,
      username: 'a@example.test', password: 'pw', from: '', to: 'not-an-email',
    },
  }, undefined), /格式不正确/)
  const email = prepareChannel({
    type: 'email',
    values: {
      smtpHost: 'smtp.example.test', smtpPort: '465', secure: true,
      username: 'a@example.test', password: 'pw', from: '', to: 'b@example.test, c@example.test',
    },
  }, undefined)
  assert.equal(email.values.smtpPort, 465)
  assert.equal(email.values.from, 'a@example.test')
  assert.equal(email.values.to, 'b@example.test, c@example.test')
})

function makeTurn(sessionId, userText, assistantText) {
  const events = [
    { seq: 0, type: 'turn/start', data: { turn: 1 } },
    { seq: 1, type: 'user/message', data: { content: [{ type: 'text', text: userText }], source: { kind: 'user' } } },
    { seq: 2, type: 'request/header', data: { header: { config: { provider: 'p', model: 'm' } }, reason: 'initial' } },
    { seq: 3, type: 'assistant/message', data: { turn: 1, step: 1, message: { content: [{ type: 'text', text: assistantText }] } } },
    { seq: 4, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
  ]
  return {
    session: {
      id: sessionId,
      header: { cwd: '/tmp/demo' },
      snapshotEvents: () => events,
    },
    turnEndEvent: events[4],
  }
}

test('turn context picks the human request, final reply, and route', () => {
  const { session, turnEndEvent } = makeTurn('s1', '帮我整理文件', '已经整理好了，共 3 个文件。')
  const info = getTurnContext(session, turnEndEvent)
  assert.equal(info.userText, '帮我整理文件')
  assert.equal(info.assistantText, '已经整理好了，共 3 个文件。')
  assert.deepEqual(info.route, { provider: 'p', model: 'm' })
})

test('prepareNotification uses the model summary when available', async () => {
  const { session, turnEndEvent } = makeTurn('s1', '帮我整理文件', '已经整理好了，共 3 个文件。')
  const llm = {
    async prepareCall(config, signal, configure) {
      assert.equal(config.provider, 'p')
      assert.equal(config.model, 'm')
      const controls = configure({ ...config }, { reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } })
      assert.equal(controls.reasoningEffort, 'low')
      return {
        config: { ...controls },
        async *stream(options) {
          assert.match(options.messages[0].content[0].text, /帮我整理文件/)
          yield { type: 'text-delta', text: '整理了 3 个文件' }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }
    },
  }
  const ctx = {
    get(name) {
      if (name === 'llm') return llm
      if (name === 'sessionTitle') return { get: () => ({ text: '文件整理' }) }
      return undefined
    },
  }
  const notification = await prepareNotification(ctx, session, turnEndEvent, { aiSummary: true }, new AbortController().signal)
  assert.equal(notification.title, '【任务完成】文件整理')
  assert.equal(notification.content, '整理了 3 个文件')
  assert.equal(notification.contentSource, 'ai-summary')
  assert.equal(notification.summaryStatus, 'ok')
  assert.deepEqual(notification.summaryRoute, { provider: 'p', model: 'm' })
  assert.equal(notification.summaryModelMode, 'follow-session')
  assert.match(notification.message, /时间：\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/)
})

test('prepareNotification falls back to the last reply when no LLM is available', async () => {
  const { session, turnEndEvent } = makeTurn('s2', '帮我看看', '**完成了**\n\n```js\nx()\n```\n最后一句。')
  const ctx = { get() { return undefined } }
  const notification = await prepareNotification(ctx, session, turnEndEvent, { aiSummary: true }, new AbortController().signal)
  assert.equal(notification.session, '帮我看看')
  assert.match(notification.content, /完成了/)
  assert.match(notification.content, /最后一句/)
  assert.doesNotMatch(notification.content, /\*\*/)
  assert.equal(notification.contentSource, 'last-reply')
  assert.equal(notification.summaryStatus, 'failed')
  assert.match(notification.summaryError, /LLM 服务不可用/)
})

test('prepareNotification uses the fixed text when no assistant text exists', async () => {
  const { session, turnEndEvent } = makeTurn('s3', '空回复', '')
  const ctx = { get() { return undefined } }
  const notification = await prepareNotification(ctx, session, turnEndEvent, { aiSummary: true }, new AbortController().signal)
  assert.equal(notification.content, '任务完成了')
  assert.equal(notification.contentSource, 'fixed')
  assert.equal(notification.summaryStatus, 'skipped')
})

test('generateSummary rejects when the model returns nothing', async () => {
  const llm = {
    async prepareCall() {
      return {
        config: { provider: 'p', model: 'm', maxTokens: 512 },
        async *stream() {
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }
    },
  }
  const ctx = { get(name) { return name === 'llm' ? llm : undefined } }
  await assert.rejects(
    generateSummary(ctx, {
      session: { id: 's' },
      route: { provider: 'p', model: 'm' },
      userText: 'u',
      assistantText: 'a',
    }, new AbortController().signal),
    /摘要为空/,
  )
})

test('plainText strips markdown wrappers', () => {
  assert.equal(plainText('**粗体** [链接](https://x.test)'), '粗体 链接')
})


test('SMTP client sends EHLO, AUTH LOGIN, and a base64 message', async () => {
  const received = { commands: [], username: '', password: '', data: '' }
  let dataMode = false
  const server = net.createServer(socket => {
    let buffer = ''
    let authStep = 0
    socket.write('220 test ESMTP\r\n')
    socket.on('data', chunk => {
      buffer += chunk.toString('utf8')
      if (dataMode) {
        const marker = buffer.indexOf('\r\n.\r\n')
        if (marker < 0) return
        received.data = buffer.slice(0, marker)
        buffer = buffer.slice(marker + 5)
        dataMode = false
        socket.write('250 queued\r\n')
      }
      let index
      while ((index = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, index).replace(/\r$/, '')
        buffer = buffer.slice(index + 1)
        if (authStep === 1) {
          received.username = Buffer.from(line, 'base64').toString('utf8')
          authStep = 2
          socket.write('334 UGFzc3dvcmQ6\r\n')
          continue
        }
        if (authStep === 2) {
          received.password = Buffer.from(line, 'base64').toString('utf8')
          authStep = 0
          socket.write('235 ok\r\n')
          continue
        }
        received.commands.push(line)
        if (line.toUpperCase().startsWith('EHLO')) socket.write('250-test\r\n250-AUTH LOGIN\r\n250 OK\r\n')
        else if (line.toUpperCase() === 'AUTH LOGIN') {
          authStep = 1
          socket.write('334 VXNlcm5hbWU6\r\n')
        } else if (line.toUpperCase().startsWith('MAIL FROM') || line.toUpperCase().startsWith('RCPT TO')) {
          socket.write('250 ok\r\n')
        } else if (line.toUpperCase() === 'DATA') {
          dataMode = true
          socket.write('354 go ahead\r\n')
        } else if (line.toUpperCase() === 'QUIT') {
          socket.write('221 bye\r\n')
          socket.end()
        } else {
          socket.write('500 unknown\r\n')
        }
      }
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  try {
    await sendSmtpMail({
      host: '127.0.0.1',
      port,
      secure: false,
      username: 'user@example.test',
      password: 'secret',
      from: 'user@example.test',
      to: ['to@example.test'],
      subject: '[DSH] 测试通知',
      text: '你好\n第二行',
    }, new AbortController().signal)
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
  assert.equal(received.username, 'user@example.test')
  assert.equal(received.password, 'secret')
  assert.match(received.data, /^From: user@example\.test/m)
  assert.match(received.data, /^Subject: =\?UTF-8\?B\?/m)
  const separator = received.data.indexOf('\r\n\r\n')
  assert.ok(separator >= 0)
  const encoded = received.data.slice(separator + 4).replace(/\r\n/g, '')
  assert.equal(Buffer.from(encoded, 'base64').toString('utf8'), '你好\n第二行')
})


test('prepareNotification reports an error turn with its error message', async () => {
  const { session, turnEndEvent } = makeTurn('s4', '帮我运行', '')
  turnEndEvent.data.reason = { kind: 'error', error: { message: '工具执行失败：boom' } }
  const ctx = { get() { return undefined } }
  const notification = await prepareNotification(ctx, session, turnEndEvent, { aiSummary: true }, new AbortController().signal)
  assert.match(notification.title, /^【任务出错】/)
  assert.match(notification.content, /boom/)
  assert.equal(notification.status, 'error')
  assert.equal(notification.contentSource, 'error')
  assert.equal(notification.summaryStatus, 'not-attempted')
})


test('turn context reuses the latest earlier model route when this turn logs no header', () => {
  const events = [
    { seq: 0, type: 'turn/start', data: { turn: 1 } },
    { seq: 1, type: 'user/message', data: { content: [{ type: 'text', text: '第一轮' }], source: { kind: 'user' } } },
    { seq: 2, type: 'request/header', data: { header: { config: { provider: 'p', model: 'm' } }, reason: 'initial' } },
    { seq: 3, type: 'assistant/message', data: { turn: 1, step: 1, message: { content: [{ type: 'text', text: '第一次回复' }] } } },
    { seq: 4, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
    { seq: 5, type: 'turn/start', data: { turn: 2 } },
    { seq: 6, type: 'user/message', data: { content: [{ type: 'text', text: '第二轮' }], source: { kind: 'user' } } },
    { seq: 7, type: 'assistant/message', data: { turn: 2, step: 1, message: { content: [{ type: 'text', text: '第二次回复' }] } } },
    { seq: 8, type: 'turn/end', data: { turn: 2, reason: { kind: 'completed' } } },
  ]
  const session = {
    id: 's5',
    header: { cwd: '/tmp/demo' },
    snapshotEvents: () => events,
  }
  const info = getTurnContext(session, events[8])
  assert.equal(info.userText, '第二轮')
  assert.equal(info.assistantText, '第二次回复')
  assert.deepEqual(info.route, { provider: 'p', model: 'm' })
})


test('auto summary model chooses a lightweight model and fixed mode uses the chosen model', async () => {
  const { session, turnEndEvent } = makeTurn('s6', '总结一下', '已经完成。')
  const used = []
  const llm = {
    listProviders: () => [{ id: 'p', name: 'Provider P' }],
    async listModels(provider) {
      return [
        { provider, id: 'pro', name: 'Pro' },
        { provider, id: 'flash', name: 'Flash Lite' },
      ]
    },
    async prepareCall(config, signal, configure) {
      used.push(config)
      const controls = configure({ ...config }, { reasoning: { efforts: [{ id: 'low' }] } })
      return {
        config: { provider: config.provider, model: config.model, ...controls },
        async *stream() {
          yield { type: 'text-delta', text: '摘要' }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }
    },
  }
  const ctx = {
    get(name) {
      if (name === 'llm') return llm
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'p', model: 'default' }) }
      return undefined
    },
  }
  const auto = await prepareNotification(ctx, session, turnEndEvent, {
    aiSummary: true,
    summaryModelMode: 'auto',
  }, new AbortController().signal)
  assert.equal(auto.contentSource, 'ai-summary')
  assert.equal(auto.summaryStatus, 'ok')
  assert.deepEqual(auto.summaryRoute, { provider: 'p', model: 'flash' })
  assert.equal(used[0].model, 'flash')

  const fixed = await prepareNotification(ctx, session, turnEndEvent, {
    aiSummary: true,
    summaryModelMode: 'fixed',
    summaryProvider: 'p',
    summaryModel: 'pro',
  }, new AbortController().signal)
  assert.equal(fixed.summaryRoute.model, 'pro')
  assert.equal(used[1].model, 'pro')
})

test('disabled AI summary records its source as the last assistant reply', async () => {
  const { session, turnEndEvent } = makeTurn('s7', '总结一下', '这是最后一条回复。')
  const ctx = { get() { return undefined } }
  const notification = await prepareNotification(ctx, session, turnEndEvent, {
    aiSummary: false,
  }, new AbortController().signal)
  assert.equal(notification.contentSource, 'last-reply')
  assert.equal(notification.summaryStatus, 'disabled')
  assert.equal(notification.content, '这是最后一条回复。')
})

test('store rejects a fixed summary model without a selected route', async () => {
  const { ctx } = makeCredentialCtx()
  await assert.rejects(
    saveState(ctx, { settings: { summaryModelMode: 'fixed' }, channels: [] }),
    /指定模型/,
  )
  const saved = await saveState(ctx, { settings: { summaryModelMode: 'auto' }, channels: [] })
  assert.equal(saved.settings.summaryModelMode, 'auto')
  assert.equal(saved.settings.summaryProvider, '')
})
