/**
 * Host half of the completion-notify bundle.
 *
 * Listens for finished top-level turns, asks the just-used model for a short
 * completion sentence with deterministic fallbacks, and sends the result to
 * every enabled channel. The web settings API is separate from the DSH /api
 * gateway route, so it applies the Connection service's own request fence.
 */
import {
  loadState,
  saveState,
  sanitizeStateForUi,
  prepareSingleChannel,
  StoreValidationError,
} from './lib/store.js'
import { sendWithRetry } from './lib/channels.js'
import { prepareNotification, buildTestMessage } from './lib/notify.js'
import { getAvailableModels, getDefaultModel } from './lib/models.js'

export const name = 'completion-notify'

export const inject = ['credentials']

const IDLE_DELAY_MS = 1_500
const RECENT_LIMIT = 20
const RATE_LIMIT_MS = 900
const MAX_BODY_BYTES = 256 * 1024

function serviceOf(ctx, name) {
  if (!ctx) return undefined
  if (typeof ctx.get === 'function') {
    try {
      const value = ctx.get(name, false)
      if (value !== undefined) return value
    } catch {
      // try the property form below
    }
  }
  try {
    return ctx[name]
  } catch {
    return undefined
  }
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

function safeLog(ctx, level, message) {
  try {
    const logger = ctx?.logger
    const method = logger?.[level]
    if (typeof method === 'function') method.call(logger, message)
  } catch {
    // logging must never affect the main flow
  }
}

function isLoopbackAddress(address) {
  if (typeof address !== 'string') return false
  const normalized = address.toLowerCase()
  if (normalized === '::1') return true
  const v4 = normalized.startsWith('::ffff:') ? normalized.slice(7) : normalized
  const parts = v4.split('.')
  return parts.length === 4 && parts[0] === '127'
    && parts.every(part => /^\d{1,3}$/.test(part) && Number(part) <= 255)
}

function isLoopbackHostname(hostname) {
  if (hostname === 'localhost' || hostname === '[::1]') return true
  const parts = hostname.split('.')
  return parts.length === 4 && parts[0] === '127'
    && parts.every(part => /^\d{1,3}$/.test(part) && Number(part) <= 255)
}

function isLoopbackRequest(req) {
  if (!isLoopbackAddress(req.socket?.remoteAddress)) return false
  const host = req.headers?.host
  if (typeof host !== 'string') return false
  let hostUrl
  try {
    hostUrl = new URL('http://' + host)
  } catch {
    return false
  }
  if (!isLoopbackHostname(hostUrl.hostname)) return false
  if (req.headers['sec-fetch-site'] === 'cross-site') return false
  const origin = req.headers.origin
  if (origin === undefined) return true
  try {
    return new URL(origin).host === hostUrl.host
  } catch {
    return false
  }
}

/** Admit a verified loopback or paired request, otherwise reuse the Connection fence. */
function requestRejection(ctx, req) {
  if (isLoopbackRequest(req)) return undefined
  const pairing = serviceOf(ctx, 'remoteWebUiPairing')
  if (pairing && typeof pairing.isPairedDevice === 'function') {
    try {
      if (pairing.isPairedDevice(req) === true) return undefined
    } catch {
      // fall through to the Connection fence
    }
  }
  const connection = serviceOf(ctx, 'connection')
  if (connection && typeof connection.requestRejection === 'function') {
    try {
      return connection.requestRejection(req)
    } catch {
      return 403
    }
  }
  return 403
}

function writeJson(res, status, body, headers = {}) {
  if (res.headersSent) return
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
    ...headers,
  })
  res.end(JSON.stringify(body))
}

class BodyError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new BodyError('请求内容过大', 413)
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  if (text.trim() === '') return {}
  try {
    const parsed = JSON.parse(text)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('not an object')
    }
    return parsed
  } catch {
    throw new BodyError('请求内容不是合法的 JSON 对象', 400)
  }
}

function sleep(ms, signal) {
  return new Promise(resolve => {
    if (signal?.aborted || ms <= 0) {
      resolve()
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      resolve()
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export function apply(ctx) {
  const lifetime = new AbortController()
  const pendingIdle = new Map()
  const channelChains = new Map()
  const channelLastSent = new Map()
  const seen = new Map()
  const recent = []

  const recordRecent = (entry) => {
    recent.unshift({ ...entry, at: new Date().toISOString() })
    if (recent.length > RECENT_LIMIT) recent.length = RECENT_LIMIT
  }

  const remember = (key) => {
    seen.set(key, Date.now())
    if (seen.size > 500) {
      const now = Date.now()
      for (const [item, time] of seen) {
        if (now - time > 10 * 60 * 1000 || seen.size > 500) seen.delete(item)
        if (seen.size <= 500) break
      }
    }
  }

  const enqueueChannel = (channelId, task) => {
    const previous = channelChains.get(channelId) ?? Promise.resolve()
    const next = previous
      .catch(() => {})
      .then(task)
      .catch(error => {
        safeLog(ctx, 'warn', `completion-notify: 通道任务异常：${errorMessage(error)}`)
      })
      .finally(() => {
        if (channelChains.get(channelId) === next) channelChains.delete(channelId)
      })
    channelChains.set(channelId, next)
    return next
  }

  const dispatch = async (session, turnEndEvent, state) => {
    const channels = state.channels.filter(channel => channel.enabled)
    if (!state.settings.enabled || channels.length === 0) return
    const payload = await prepareNotification(ctx, session, turnEndEvent, state.settings, lifetime.signal)
    if (lifetime.signal.aborted) return
    const diagnostics = {
      message: payload.message,
      contentSource: payload.contentSource,
      summaryStatus: payload.summaryStatus,
      summaryError: payload.summaryError,
      summaryRoute: payload.summaryRoute,
      summaryModelMode: payload.summaryModelMode,
    }
    for (const channel of channels) {
      enqueueChannel(channel.id, async () => {
        const last = channelLastSent.get(channel.id) ?? 0
        const wait = Math.max(0, RATE_LIMIT_MS - (Date.now() - last))
        if (wait > 0) await sleep(wait, lifetime.signal)
        if (lifetime.signal.aborted) return
        channelLastSent.set(channel.id, Date.now())
        try {
          await sendWithRetry(channel, payload, {
            attempts: 3,
            signal: lifetime.signal,
            log: message => safeLog(ctx, 'info', `completion-notify: 通道「${channel.name}」${message}`),
          })
          recordRecent({
            channelId: channel.id,
            channelName: channel.name,
            type: channel.type,
            ok: true,
            test: false,
            ...diagnostics,
          })
        } catch (error) {
          const failure = errorMessage(error)
          recordRecent({
            channelId: channel.id,
            channelName: channel.name,
            type: channel.type,
            ok: false,
            error: failure,
            test: false,
            ...diagnostics,
          })
          safeLog(ctx, 'warn', `completion-notify: 通道「${channel.name}」发送失败：${message}`)
        }
      })
    }
  }

  const cancelIdle = (sessionId) => {
    const pending = pendingIdle.get(String(sessionId))
    if (pending) {
      clearTimeout(pending.timer)
      pendingIdle.delete(String(sessionId))
    }
  }

  const scheduleIdle = (session, turnEndEvent) => {
    const id = String(session.id)
    cancelIdle(id)
    const timer = setTimeout(() => {
      pendingIdle.delete(id)
      if (lifetime.signal.aborted) return
      const agents = serviceOf(ctx, 'agents')
      const agent = agents && typeof agents.get === 'function' ? agents.get(session.id) : undefined
      if (agent && agent.status !== 'idle') return
      try {
        const events = session.snapshotEvents()
        const last = events[events.length - 1]
        if (last && turnEndEvent.seq !== undefined && last.seq > turnEndEvent.seq && last.type !== 'turn/end') {
          return
        }
      } catch {
        // a disposed session is handled by the event below
      }
      void (async () => {
        let latest
        try {
          latest = await loadState(ctx)
        } catch (error) {
          safeLog(ctx, 'warn', `completion-notify: 读取设置失败：${errorMessage(error)}`)
          return
        }
        if (!latest.settings.enabled) return
        if (latest.channels.every(channel => !channel.enabled)) return
        await dispatch(session, turnEndEvent, latest)
      })().catch(error => {
        safeLog(ctx, 'warn', `completion-notify: 发送任务异常：${errorMessage(error)}`)
      })
    }, IDLE_DELAY_MS)
    if (typeof timer.unref === 'function') timer.unref()
    pendingIdle.set(id, { timer })
  }

  const handleTurnEnd = (session, turnEndEvent) => {
    const header = session?.header ?? {}
    if (header.origin === 'subagent' || (header.delegationDepth ?? 0) > 0) return
    const kind = turnEndEvent?.data?.reason?.kind
    void (async () => {
      let state
      try {
        state = await loadState(ctx)
      } catch (error) {
        safeLog(ctx, 'warn', `completion-notify: 读取设置失败：${errorMessage(error)}`)
        return
      }
      if (!state.settings.enabled) return
      if (state.channels.every(channel => !channel.enabled)) return
      if (kind !== 'completed' && !(kind === 'error' && state.settings.notifyOnFailure)) return
      const key = `${session.id}:${turnEndEvent?.data?.turn}:${turnEndEvent?.seq ?? session.seq}`
      if (seen.has(key)) return
      remember(key)
      if (state.settings.idleOnly) {
        scheduleIdle(session, turnEndEvent)
        return
      }
      await dispatch(session, turnEndEvent, state)
    })().catch(error => {
      safeLog(ctx, 'warn', `completion-notify: 处理轮次失败：${errorMessage(error)}`)
    })
  }

  ctx.effect(() => () => {
    lifetime.abort()
    for (const pending of pendingIdle.values()) clearTimeout(pending.timer)
    pendingIdle.clear()
    channelChains.clear()
  }, 'completion-notify lifecycle')

  ctx.on('session/event', (session, event) => {
    if (event.type === 'turn/end') handleTurnEnd(session, event)
    else if (event.type === 'turn/start') cancelIdle(session.id)
  })
  ctx.on('session/disposed', (session) => cancelIdle(session.id))

  ctx.inject(['webServer'], (webCtx) => {
    const register = (path, method, run) => {
      webCtx.effect(() => webCtx.webServer.register({
        kind: 'exact',
        path,
        handler: (req, res) => {
          const rejection = requestRejection(ctx, req)
          if (rejection !== undefined) {
            writeJson(res, rejection, { ok: false, error: rejection === 401 ? 'unauthorized' : 'forbidden' })
            return
          }
          if (req.method !== method) {
            writeJson(res, 405, { ok: false, error: 'method-not-allowed' }, { allow: method })
            return
          }
          Promise.resolve()
            .then(() => run(req, res))
            .catch(error => {
              const status = error instanceof BodyError ? error.status : 500
              writeJson(res, status, { ok: false, error: errorMessage(error) })
            })
        },
      }), `completion-notify: ${method} ${path}`)
    }

    register('/api/completion-notify/state', 'GET', async (req, res) => {
      const state = await loadState(ctx)
      const sanitized = sanitizeStateForUi(state)
      writeJson(res, 200, {
        ok: true,
        value: { ...sanitized, recent: recent.slice(0, 10) },
      })
    })

    register('/api/completion-notify/models', 'GET', async (req, res) => {
      const models = await getAvailableModels(ctx, { refresh: true })
      writeJson(res, 200, {
        ok: true,
        value: { models, default: getDefaultModel(ctx) ?? null },
      })
    })

    register('/api/completion-notify/save', 'POST', async (req, res) => {
      const body = await readJsonBody(req)
      let saved
      try {
        saved = await saveState(ctx, { settings: body.settings, channels: body.channels })
      } catch (error) {
        if (error instanceof StoreValidationError) {
          writeJson(res, 400, { ok: false, error: errorMessage(error) })
          return
        }
        throw error
      }
      const sanitized = sanitizeStateForUi(saved)
      writeJson(res, 200, {
        ok: true,
        value: { ...sanitized, recent: recent.slice(0, 10) },
      })
    })

    register('/api/completion-notify/test', 'POST', async (req, res) => {
      const body = await readJsonBody(req)
      let channel
      try {
        channel = await prepareSingleChannel(ctx, body.channel)
      } catch (error) {
        writeJson(res, 400, { ok: false, error: errorMessage(error) })
        return
      }
      const timeout = AbortSignal.timeout(30_000)
      const signal = typeof AbortSignal.any === 'function'
        ? AbortSignal.any([lifetime.signal, timeout])
        : timeout
      const testMessage = buildTestMessage()
      const testDiagnostics = {
        message: testMessage.message,
        contentSource: 'test',
      }
      try {
        await sendWithRetry(channel, testMessage, {
          attempts: 1,
          signal,
          log: message => safeLog(ctx, 'info', `completion-notify: 测试通道「${channel.name}」${message}`),
        })
        recordRecent({
          channelId: channel.id,
          channelName: channel.name,
          type: channel.type,
          ok: true,
          test: true,
          ...testDiagnostics,
        })
        writeJson(res, 200, { ok: true, value: { sent: true } })
      } catch (error) {
        const message = errorMessage(error)
        recordRecent({
          channelId: channel.id,
          channelName: channel.name,
          type: channel.type,
          ok: false,
          error: message,
          test: true,
          ...testDiagnostics,
        })
        writeJson(res, 200, { ok: false, error: message })
      }
    })
  })
}
