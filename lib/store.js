/**
 * Settings storage and validation for completion-notify.
 *
 * The whole plugin state is one owner-scoped credential record. Non-secret
 * settings and channel definitions live beside the channel secrets there so
 * the plugin needs no profile patch writes, while the settings HTTP API never
 * returns a secret value.
 */
import { randomUUID } from 'node:crypto'
import {
  CHANNEL_TYPES,
  CHANNEL_TYPE_LABELS,
  SECRET_FIELDS,
  defaultWebhookTemplate,
  parseHeaderLines,
  splitRecipients,
} from './channels.js'
import { normalizeSummaryModelMode } from './models.js'

export const STORE_KEY = 'completion-notify/settings'
export const STORE_VERSION = 1

export class StoreValidationError extends Error {}

export const SETTINGS_DEFAULTS = Object.freeze({
  enabled: true,
  aiSummary: true,
  notifyOnFailure: false,
  idleOnly: false,
  summaryModelMode: 'follow-session',
  summaryProvider: '',
  summaryModel: '',
})

const FIELD_KEYS = {
  wecom: ['webhookUrl', 'keyword'],
  dingtalk: ['webhookUrl', 'secret', 'keyword'],
  feishu: ['webhookUrl', 'secret', 'keyword'],
  email: ['smtpHost', 'smtpPort', 'secure', 'username', 'password', 'from', 'to'],
  webhook: ['url', 'method', 'contentType', 'headersText', 'bodyTemplate'],
}

const FIELD_LABELS = {
  webhookUrl: 'Webhook 地址',
  keyword: '自定义关键词',
  secret: '签名密钥',
  smtpHost: 'SMTP 服务器',
  smtpPort: 'SMTP 端口',
  secure: 'SSL/TLS',
  username: '邮箱账号',
  password: '授权码/密码',
  from: '发件人地址',
  to: '收件人',
  url: 'Webhook 地址',
  method: '请求方法',
  contentType: '数据格式',
  headersText: '请求头',
  bodyTemplate: '内容模板',
}

function asBoolean(value, fallback) {
  return typeof value === 'boolean' ? value : fallback
}

function credentialsOf(ctx) {
  if (ctx && typeof ctx.get === 'function') {
    try {
      const found = ctx.get('credentials', false)
      if (found !== undefined) return found
    } catch {
      // fall through to the property form used by test contexts
    }
  }
  try {
    return ctx?.credentials
  } catch {
    return undefined
  }
}

export function defaultState() {
  return {
    version: STORE_VERSION,
    settings: { ...SETTINGS_DEFAULTS },
    channels: [],
  }
}

export function normalizeSettings(input) {
  const value = input && typeof input === 'object' ? input : {}
  return {
    enabled: asBoolean(value.enabled, true),
    aiSummary: asBoolean(value.aiSummary, true),
    notifyOnFailure: asBoolean(value.notifyOnFailure, false),
    idleOnly: asBoolean(value.idleOnly, false),
    summaryModelMode: normalizeSummaryModelMode(value.summaryModelMode),
    summaryProvider: typeof value.summaryProvider === 'string' ? value.summaryProvider.trim() : '',
    summaryModel: typeof value.summaryModel === 'string' ? value.summaryModel.trim() : '',
  }
}

function knownValues(type, input) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {}
  const values = {}
  for (const key of FIELD_KEYS[type] ?? []) {
    if (source[key] !== undefined) values[key] = source[key]
  }
  return values
}

function normalizeStoredChannel(input) {
  if (!input || typeof input !== 'object' || !CHANNEL_TYPES.includes(input.type)) return undefined
  const id = typeof input.id === 'string' && input.id.trim() !== '' ? input.id.trim() : randomUUID()
  const name = typeof input.name === 'string' && input.name.trim() !== ''
    ? input.name.trim()
    : CHANNEL_TYPE_LABELS[input.type]
  return {
    id,
    type: input.type,
    name: name.slice(0, 80),
    enabled: asBoolean(input.enabled, true),
    values: knownValues(input.type, input.values),
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export async function loadState(ctx) {
  const credentials = credentialsOf(ctx)
  if (!credentials || typeof credentials.readRecord !== 'function') return defaultState()
  const record = await credentials.readRecord(STORE_KEY)
  if (!record || record.kind !== 'grant' || !isPlainObject(record.payload)) return defaultState()
  const payload = record.payload
  const channels = Array.isArray(payload.channels)
    ? payload.channels.map(normalizeStoredChannel).filter(Boolean)
    : []
  return {
    version: STORE_VERSION,
    settings: normalizeSettings(payload.settings),
    channels,
  }
}

function validateHttpUrl(value, channelName, field) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new StoreValidationError(`通道「${channelName}」的${FIELD_LABELS[field]}未填写`)
  }
  let parsed
  try {
    parsed = new URL(value.trim())
  } catch {
    throw new StoreValidationError(`通道「${channelName}」的${FIELD_LABELS[field]}不是有效的地址`)
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new StoreValidationError(`通道「${channelName}」的${FIELD_LABELS[field]}只支持 http 或 https`)
  }
  return value.trim()
}

function requiredString(value, channelName, field) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new StoreValidationError(`通道「${channelName}」的${FIELD_LABELS[field]}未填写`)
  }
  return value.trim()
}

function optionalString(value, fallback = '') {
  return typeof value === 'string' ? value.trim() : fallback
}

function looksLikeEmail(value) {
  return /^[^\s@]+@[^\s@]+$/.test(value)
}

function normalizeEmailValues(channelName, values) {
  const smtpHost = requiredString(values.smtpHost, channelName, 'smtpHost')
  const port = Number(values.smtpPort)
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new StoreValidationError(`通道「${channelName}」的${FIELD_LABELS.smtpPort}不是有效端口`)
  }
  const username = requiredString(values.username, channelName, 'username')
  const password = requiredString(values.password, channelName, 'password')
  const from = optionalString(values.from, '') || username
  if (!looksLikeEmail(from)) throw new StoreValidationError(`通道「${channelName}」的${FIELD_LABELS.from}格式不正确`)
  const to = splitRecipients(values.to)
  if (to.length === 0) throw new StoreValidationError(`通道「${channelName}」的${FIELD_LABELS.to}未填写`)
  for (const address of to) {
    if (!looksLikeEmail(address)) {
      throw new StoreValidationError(`通道「${channelName}」的收件人「${address}」格式不正确`)
    }
  }
  return {
    smtpHost,
    smtpPort: port,
    secure: asBoolean(values.secure, port === 465),
    username,
    password,
    from,
    to: to.join(', '),
  }
}

function normalizeWebhookValues(channelName, values) {
  const url = validateHttpUrl(values.url, channelName, 'url')
  const method = String(values.method || 'POST').toUpperCase()
  if (method !== 'GET' && method !== 'POST') {
    throw new StoreValidationError(`通道「${channelName}」的请求方法只能是 GET 或 POST`)
  }
  const contentType = String(values.contentType || 'json').toLowerCase()
  if (!['json', 'form', 'text'].includes(contentType)) {
    throw new StoreValidationError(`通道「${channelName}」的数据格式只能是 json、form 或 text`)
  }
  const headersText = typeof values.headersText === 'string' ? values.headersText.trim() : ''
  if (headersText !== '') {
    try {
      parseHeaderLines(headersText)
    } catch (error) {
      throw new StoreValidationError(`通道「${channelName}」的${error.message}`)
    }
  }
  const customTemplate = typeof values.bodyTemplate === 'string' ? values.bodyTemplate.trim() : ''
  return {
    url,
    method,
    contentType,
    headersText,
    bodyTemplate: customTemplate || defaultWebhookTemplate(contentType, method),
  }
}

/**
 * Merge an incoming channel with the stored one, apply defaults, validate the
 * complete definition, and return the storable shape. Empty or omitted secret
 * fields keep the stored value; non-secret omissions do the same, while an
 * explicitly empty non-secret value clears it.
 */
export function prepareChannel(input, existing, options = {}) {
  if (!input || typeof input !== 'object' || !CHANNEL_TYPES.includes(input.type)) {
    throw new StoreValidationError('不支持的推送通道类型')
  }
  const type = input.type
  const id = typeof input.id === 'string' && input.id.trim() !== ''
    ? input.id.trim().slice(0, 80)
    : (options.generateId ?? randomUUID)()
  const name = typeof input.name === 'string' && input.name.trim() !== ''
    ? input.name.trim().slice(0, 80)
    : CHANNEL_TYPE_LABELS[type]
  const incoming = isPlainObject(input.values) ? input.values : {}
  const previous = isPlainObject(existing?.values) ? existing.values : {}
  const values = {}

  for (const key of FIELD_KEYS[type]) {
    const secret = SECRET_FIELDS[type].includes(key)
    const raw = incoming[key]
    if (secret) {
      if (typeof raw === 'string' && raw.trim() !== '') {
        values[key] = key === 'password' ? raw : raw.trim()
      } else if (typeof previous[key] === 'string' && previous[key] !== '') {
        values[key] = previous[key]
      }
    } else if (raw !== undefined) {
      values[key] = raw
    } else if (previous[key] !== undefined) {
      values[key] = previous[key]
    }
  }

  let normalizedValues
  switch (type) {
    case 'wecom':
      normalizedValues = {
        webhookUrl: validateHttpUrl(values.webhookUrl, name, 'webhookUrl'),
        keyword: optionalString(values.keyword, ''),
      }
      break
    case 'dingtalk':
    case 'feishu':
      normalizedValues = {
        webhookUrl: validateHttpUrl(values.webhookUrl, name, 'webhookUrl'),
        secret: optionalString(values.secret, ''),
        keyword: optionalString(values.keyword, ''),
      }
      break
    case 'email':
      normalizedValues = normalizeEmailValues(name, values)
      break
    case 'webhook':
      normalizedValues = normalizeWebhookValues(name, values)
      break
    default:
      throw new StoreValidationError('不支持的推送通道类型')
  }

  return {
    id,
    type,
    name,
    enabled: asBoolean(input.enabled, true),
    values: normalizedValues,
  }
}

export function normalizeChannelsForSave(inputChannels, existingChannels) {
  if (!Array.isArray(inputChannels)) throw new StoreValidationError('通道列表格式不正确')
  const existingById = new Map((existingChannels ?? []).map(channel => [channel.id, channel]))
  const seen = new Set()
  const result = []
  for (const input of inputChannels) {
    const existing = isPlainObject(input) && typeof input.id === 'string'
      ? existingById.get(input.id)
      : undefined
    const channel = prepareChannel(input, existing)
    if (seen.has(channel.id)) channel.id = randomUUID()
    seen.add(channel.id)
    result.push(channel)
  }
  return result
}

export async function saveState(ctx, input) {
  const credentials = credentialsOf(ctx)
  if (!credentials || typeof credentials.modifyRecord !== 'function') {
    throw new Error('凭据服务不可用，无法保存设置')
  }
  const existing = await loadState(ctx)
  const settings = normalizeSettings(input?.settings)
  if (settings.summaryModelMode === 'fixed'
    && (settings.summaryProvider === '' || settings.summaryModel === '')) {
    throw new StoreValidationError('选择“指定模型”时需要选择一个具体模型')
  }
  const channels = normalizeChannelsForSave(input?.channels, existing.channels)
  const state = { version: STORE_VERSION, settings, channels }
  await credentials.modifyRecord(STORE_KEY, async () => ({ kind: 'grant', payload: state }))
  return state
}

export function sanitizeStateForUi(state) {
  return {
    settings: { ...state.settings },
    channels: state.channels.map(channel => {
      const secretSet = {}
      const values = {}
      for (const key of FIELD_KEYS[channel.type] ?? []) {
        const secret = SECRET_FIELDS[channel.type].includes(key)
        if (secret) {
          secretSet[key] = typeof channel.values?.[key] === 'string' && channel.values[key] !== ''
        } else {
          values[key] = channel.values?.[key] ?? (key === 'secure' ? false : '')
        }
      }
      return {
        id: channel.id,
        type: channel.type,
        name: channel.name,
        enabled: channel.enabled,
        values,
        secretSet,
      }
    }),
  }
}

/** Validate and merge one channel against the stored state, for a test send. */
export async function prepareSingleChannel(ctx, candidate) {
  const state = await loadState(ctx)
  const existing = state.channels.find(channel => channel.id === candidate?.id)
  return prepareChannel(candidate, existing)
}

export { CHANNEL_TYPES }
