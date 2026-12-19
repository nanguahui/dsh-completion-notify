/**
 * Push channel adapters for the completion-notify plugin.
 *
 * Each adapter receives a channel definition and a prepared message object,
 * performs one send attempt, and throws ChannelError with a retryable flag.
 * The caller owns retries, ordering, and recording.
 */
import { createHmac } from 'node:crypto'
import { sendSmtpMail, SmtpError } from './smtp.js'

export const CHANNEL_TYPES = ['wecom', 'dingtalk', 'feishu', 'email', 'webhook']

export const CHANNEL_TYPE_LABELS = {
  wecom: '企业微信机器人',
  dingtalk: '钉钉机器人',
  feishu: '飞书机器人',
  email: '邮箱',
  webhook: '通用 Webhook',
}

/** Fields that are secrets and are never returned by the settings API. */
export const SECRET_FIELDS = {
  wecom: ['webhookUrl'],
  dingtalk: ['webhookUrl', 'secret'],
  feishu: ['webhookUrl', 'secret'],
  email: ['password'],
  webhook: ['url', 'headersText'],
}

export class ChannelError extends Error {
  constructor(message, retryable = true) {
    super(message)
    this.name = 'ChannelError'
    this.retryable = retryable
  }
}

const REQUEST_TIMEOUT_MS = 10_000
const USER_AGENT = 'dsh-completion-notify/1.0'

function clip(text, max) {
  const value = String(text ?? '')
  return value.length > max ? `${value.slice(0, Math.max(0, max - 1))}…` : value
}

function clipUtf8(text, maxBytes) {
  const value = String(text ?? '')
  if (Buffer.byteLength(value, 'utf8') <= maxBytes) return value
  const limit = Math.max(0, maxBytes - 3)
  let used = 0
  let out = ''
  for (const char of value) {
    const bytes = Buffer.byteLength(char, 'utf8')
    if (used + bytes > limit) break
    out += char
    used += bytes
  }
  return `${out}…`
}

function requestSignal(signal, timeoutMs = REQUEST_TIMEOUT_MS) {
  const timeout = AbortSignal.timeout(timeoutMs)
  if (!signal) return timeout
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : timeout
}

async function fetchText(fetchImpl, url, init, label) {
  const doFetch = fetchImpl ?? globalThis.fetch
  let response
  try {
    const headers = new Headers(init.headers)
    headers.set('accept-encoding', 'identity')
    response = await doFetch(url, { ...init, headers })
  } catch (error) {
    if (init.signal?.aborted) {
      throw new ChannelError(`${label}请求超时或已取消`, true)
    }
    throw new ChannelError(`${label}网络请求失败：${error?.message ?? String(error)}`, true)
  }
  const text = await response.text().catch(() => '')
  if (!response.ok) {
    const retryable = response.status === 429 || response.status >= 500
    throw new ChannelError(`${label}返回 HTTP ${response.status}${text ? `：${clip(text, 200)}` : ''}`, retryable)
  }
  return text
}

function parseJson(text, label) {
  try {
    return JSON.parse(text)
  } catch {
    throw new ChannelError(`${label}返回了无法识别的响应：${clip(text, 200)}`, false)
  }
}

function ensureKeyword(content, keyword) {
  const key = typeof keyword === 'string' ? keyword.trim() : ''
  if (key !== '' && !content.includes(key)) return `${key}\n${content}`
  return content
}

export function splitRecipients(value) {
  return String(value ?? '')
    .split(/[\s,;，；]+/)
    .map(part => part.trim())
    .filter(Boolean)
}

export function defaultWebhookTemplate(contentType, method) {
  if (String(method ?? 'POST').toUpperCase() === 'GET') {
    return 'title={{title}}&content={{content}}&message={{message}}'
  }
  switch (contentType) {
    case 'form':
      return 'title={{title}}&content={{content}}&message={{message}}'
    case 'text':
      return '{{message}}'
    default:
      return '{"title":"{{title}}","content":"{{content}}","message":"{{message}}"}'
  }
}

export function parseHeaderLines(text) {
  const headers = {}
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    const index = trimmed.indexOf(':')
    if (index <= 0) throw new ChannelError('请求头格式应为每行 Name: Value', false)
    const name = trimmed.slice(0, index).trim()
    const value = trimmed.slice(index + 1).trim()
    if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name)) {
      throw new ChannelError(`请求头名称无效：${name}`, false)
    }
    headers[name] = value
  }
  return headers
}

function setHeader(headers, name, value) {
  const lower = name.toLowerCase()
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) {
      headers[key] = value
      return
    }
  }
  headers[name] = value
}

function renderTextTemplate(template, vars) {
  return String(template ?? '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key) => {
    const value = vars[key]
    return value === undefined ? match : String(value)
  })
}

function renderEncodedTemplate(template, vars) {
  return String(template ?? '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key) => {
    const value = vars[key]
    return value === undefined ? match : encodeURIComponent(String(value))
  })
}

function renderJsonTemplate(template, vars) {
  return String(template ?? '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key) => {
    const value = vars[key]
    return value === undefined ? match : JSON.stringify(String(value)).slice(1, -1)
  })
}

function signDingTalk(url, secret) {
  const timestamp = Date.now()
  const sign = createHmac('sha256', secret)
    .update(`${timestamp}\n${secret}`)
    .digest('base64')
  const signed = new URL(url)
  signed.searchParams.set('timestamp', String(timestamp))
  signed.searchParams.set('sign', sign)
  return signed.toString()
}

function signFeishu(secret) {
  const timestamp = Math.floor(Date.now() / 1000)
  const sign = createHmac('sha256', `${timestamp}\n${secret}`).digest('base64')
  return { timestamp: String(timestamp), sign }
}

function variablesFor(message) {
  return {
    title: message.title ?? '',
    content: message.content ?? '',
    message: message.message ?? '',
    session: message.session ?? '',
    sessionId: message.sessionId ?? '',
    turn: message.turn === undefined ? '' : String(message.turn),
    time: message.time ?? '',
    status: message.status ?? '',
  }
}

async function sendWecom(channel, message, { signal, fetchImpl }) {
  const url = channel.values?.webhookUrl
  if (typeof url !== 'string' || url === '') throw new ChannelError('缺少企业微信 Webhook 地址', false)
  const content = clipUtf8(ensureKeyword(message.message, channel.values?.keyword), 2_000)
  const body = JSON.stringify({ msgtype: 'text', text: { content } })
  const text = await fetchText(fetchImpl, url, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body,
    signal: requestSignal(signal),
  }, '企业微信')
  const data = parseJson(text, '企业微信')
  if (data?.errcode !== 0) {
    const retryable = data?.errcode === -1 || data?.errcode === 45009
    throw new ChannelError(`企业微信返回错误：${data?.errcode ?? '未知'} ${data?.errmsg ?? clip(text, 200)}`, retryable)
  }
}

async function sendDingTalk(channel, message, { signal, fetchImpl }) {
  const rawUrl = channel.values?.webhookUrl
  if (typeof rawUrl !== 'string' || rawUrl === '') throw new ChannelError('缺少钉钉 Webhook 地址', false)
  const secret = typeof channel.values?.secret === 'string' ? channel.values.secret.trim() : ''
  const url = secret === '' ? rawUrl : signDingTalk(rawUrl, secret)
  const content = clipUtf8(ensureKeyword(message.message, channel.values?.keyword), 18_000)
  const body = JSON.stringify({ msgtype: 'text', text: { content } })
  const text = await fetchText(fetchImpl, url, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body,
    signal: requestSignal(signal),
  }, '钉钉')
  const data = parseJson(text, '钉钉')
  if (data?.errcode !== 0) {
    const retryable = data?.errcode === -1
    throw new ChannelError(`钉钉返回错误：${data?.errcode ?? '未知'} ${data?.errmsg ?? clip(text, 200)}`, retryable)
  }
}

async function sendFeishu(channel, message, { signal, fetchImpl }) {
  const url = channel.values?.webhookUrl
  if (typeof url !== 'string' || url === '') throw new ChannelError('缺少飞书 Webhook 地址', false)
  const secret = typeof channel.values?.secret === 'string' ? channel.values.secret.trim() : ''
  const content = clipUtf8(ensureKeyword(message.message, channel.values?.keyword), 18_000)
  const payload = { msg_type: 'text', content: { text: content } }
  if (secret !== '') Object.assign(payload, signFeishu(secret))
  const text = await fetchText(fetchImpl, url, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify(payload),
    signal: requestSignal(signal),
  }, '飞书')
  const data = parseJson(text, '飞书')
  const code = data?.code ?? data?.StatusCode
  if (code !== 0) {
    const retryable = code === 11232 || code === 99991400
    throw new ChannelError(`飞书返回错误：${code ?? '未知'} ${data?.msg ?? data?.StatusMessage ?? clip(text, 200)}`, retryable)
  }
}

async function sendEmail(channel, message, { signal }) {
  const v = channel.values ?? {}
  const to = splitRecipients(v.to)
  if (to.length === 0) throw new ChannelError('收件人为空', false)
  try {
    await sendSmtpMail({
      host: v.smtpHost,
      port: Number(v.smtpPort) || 465,
      secure: Boolean(v.secure),
      username: v.username,
      password: v.password,
      from: v.from || v.username,
      to,
      subject: `[DSH] ${message.title}`,
      text: message.message,
    }, signal)
  } catch (error) {
    const detail = error instanceof SmtpError ? error.message : (error?.message ?? String(error))
    throw new ChannelError(`邮件发送失败：${detail}`, true)
  }
}

async function sendWebhook(channel, message, { signal, fetchImpl }) {
  const v = channel.values ?? {}
  if (typeof v.url !== 'string' || v.url === '') throw new ChannelError('缺少 Webhook 地址', false)
  const vars = variablesFor(message)
  const method = String(v.method || 'POST').toUpperCase()
  const contentType = String(v.contentType || 'json').toLowerCase()
  const headers = { 'user-agent': USER_AGENT, ...parseHeaderLines(v.headersText) }
  const template = String(v.bodyTemplate || '').trim() || defaultWebhookTemplate(contentType, method)
  let url = renderEncodedTemplate(v.url, vars)
  let body
  if (method === 'GET') {
    if (template !== '') {
      const query = renderEncodedTemplate(template, vars).replace(/^[?&]+/, '')
      if (query !== '') url += (url.includes('?') ? '&' : '?') + query
    }
  } else if (contentType === 'json') {
    body = renderJsonTemplate(template, vars)
    try {
      JSON.parse(body)
    } catch (error) {
      throw new ChannelError(`JSON 模板渲染后不是合法 JSON：${error?.message ?? String(error)}`, false)
    }
    setHeader(headers, 'content-type', 'application/json; charset=utf-8')
  } else if (contentType === 'form') {
    const rendered = renderEncodedTemplate(template, vars)
    body = new URLSearchParams(rendered).toString()
    setHeader(headers, 'content-type', 'application/x-www-form-urlencoded; charset=utf-8')
  } else {
    body = renderTextTemplate(template, vars)
    setHeader(headers, 'content-type', 'text/plain; charset=utf-8')
  }
  await fetchText(fetchImpl, url, {
    method,
    headers,
    body,
    signal: requestSignal(signal),
  }, 'Webhook')
}

/** Perform one send attempt for a channel. */
export async function sendChannel(channel, message, options = {}) {
  if (!channel || !CHANNEL_TYPES.includes(channel.type)) {
    throw new ChannelError('不支持的通道类型', false)
  }
  switch (channel.type) {
    case 'wecom': return sendWecom(channel, message, options)
    case 'dingtalk': return sendDingTalk(channel, message, options)
    case 'feishu': return sendFeishu(channel, message, options)
    case 'email': return sendEmail(channel, message, options)
    case 'webhook': return sendWebhook(channel, message, options)
    default: throw new ChannelError('不支持的通道类型', false)
  }
}

function delay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new ChannelError('发送已取消', true))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new ChannelError('发送已取消', true))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/** Send one notification with bounded retries and exponential-ish delays. */
export async function sendWithRetry(channel, message, options = {}) {
  const {
    attempts = 3,
    signal,
    log,
    fetchImpl = globalThis.fetch,
    delays = [1_000, 5_000, 15_000],
  } = options
  let lastError
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if (signal?.aborted) throw new ChannelError('发送已取消', true)
    try {
      await sendChannel(channel, message, { signal, fetchImpl })
      return { attempts: attempt }
    } catch (error) {
      const wrapped = error instanceof ChannelError
        ? error
        : new ChannelError(error?.message ?? String(error), true)
      lastError = wrapped
      if (attempt >= attempts || wrapped.retryable === false) break
      const wait = delays[attempt - 1] ?? 15_000
      log?.(`第 ${attempt} 次发送失败，${wait}ms 后重试：${wrapped.message}`)
      await delay(wait, signal)
    }
  }
  throw lastError
}
