/**
 * Notification content: turn inspection, AI summary with deterministic
 * fallbacks, session naming, and message formatting.
 */
import { normalizeSummaryModelMode, resolveSummaryRoutes } from './models.js'

export const SUMMARY_TIMEOUT_MS = 15_000
export const SUMMARY_MAX_CHARS = 40
export const FALLBACK_MAX_CHARS = 320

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

export function clipText(value, max) {
  const chars = Array.from(String(value ?? ''))
  if (chars.length <= max) return chars.join('')
  return `${chars.slice(0, Math.max(0, max - 1)).join('')}…`
}

export function plainText(value) {
  return String(value ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s{0,3}(?:#{1,6}|>|[-+*]|\d+[.)])\s+/gm, ' ')
    .replace(/(\*\*|__|~~)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function extractText(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (block && block.type === 'text' && typeof block.text === 'string') parts.push(block.text)
  }
  return parts.join('\n').trim()
}

/** Read the user prompt, final assistant reply, and latest model route of one turn. */
export function getTurnContext(session, turnEndEvent) {
  const events = session && typeof session.snapshotEvents === 'function'
    ? session.snapshotEvents()
    : []
  const turn = turnEndEvent?.data?.turn
  let endIndex = events.findIndex(event => event.seq === turnEndEvent?.seq)
  if (endIndex < 0) endIndex = events.length - 1
  let startIndex = 0
  for (let index = endIndex; index >= 0; index -= 1) {
    const event = events[index]
    if (event.type === 'turn/start' && event.data?.turn === turn) {
      startIndex = index
      break
    }
  }
  const slice = endIndex >= startIndex ? events.slice(startIndex, endIndex + 1) : []
  const userMessages = []
  const assistantMessages = []
  let route
  for (const event of slice) {
    if (event.type === 'user/message') {
      const text = extractText(event.data?.content)
      if (text !== '') {
        userMessages.push({ text, sourceKind: event.data?.source?.kind })
      }
    } else if (event.type === 'assistant/message') {
      const text = extractText(event.data?.message?.content)
      if (text !== '') assistantMessages.push(text)
    }
  }
  for (let index = endIndex; index >= 0; index -= 1) {
    const event = events[index]
    if (event.type !== 'request/header') continue
    const config = event.data?.header?.config
    if (config && typeof config.provider === 'string' && typeof config.model === 'string') {
      route = { provider: config.provider, model: config.model }
      break
    }
  }
  const humanMessages = userMessages.filter(message => message.sourceKind === 'user')
  const selectedUsers = humanMessages.length > 0 ? humanMessages : userMessages
  return {
    userText: selectedUsers.map(message => message.text).join('\n\n'),
    assistantText: assistantMessages.length > 0 ? assistantMessages[assistantMessages.length - 1] : '',
    route,
  }
}

export function formatTime(date = new Date()) {
  const parts = new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    hourCycle: 'h23',
  }).formatToParts(date)
  const get = type => parts.find(part => part.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`
}

export function resolveSessionName(ctx, session, info) {
  const titleService = serviceOf(ctx, 'sessionTitle')
  if (titleService && typeof titleService.get === 'function') {
    try {
      const title = titleService.get(session)
      if (title && typeof title.text === 'string' && title.text.trim() !== '') {
        return clipText(title.text.trim(), 40)
      }
    } catch {
      // fall through to the deterministic fallbacks
    }
  }
  if (info?.userText) {
    const fromPrompt = plainText(info.userText)
    if (fromPrompt !== '') return clipText(fromPrompt, 24)
  }
  const cwd = session?.header?.cwd
  if (typeof cwd === 'string' && cwd !== '') {
    const parts = cwd.split(/[\\/]/).filter(Boolean)
    if (parts.length > 0) return clipText(parts[parts.length - 1], 40)
  }
  return 'DSH 会话'
}

function combineSignals(signals) {
  const valid = signals.filter(Boolean)
  if (valid.length === 0) return undefined
  if (valid.length === 1) return valid[0]
  if (typeof AbortSignal.any === 'function') return AbortSignal.any(valid)
  const controller = new AbortController()
  for (const signal of valid) {
    if (signal.aborted) {
      controller.abort(signal.reason)
      break
    }
    signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true })
  }
  return controller.signal
}

/**
 * Ask one model for a short sentence about the completed turn.
 * One auxiliary call, bounded by the supplied timeout or SUMMARY_TIMEOUT_MS;
 * failures are thrown for the caller's fallback chain.
 */
export async function generateSummary(ctx, input, lifetimeSignal, options = {}) {
  const llm = serviceOf(ctx, 'llm')
  if (!llm || typeof llm.prepareCall !== 'function') throw new Error('LLM 服务不可用')
  if (!input.route) throw new Error('没有可用的模型路由')
  const requested = Number(options?.timeoutMs)
  const timeoutMs = Number.isFinite(requested) && requested > 0
    ? Math.max(1, Math.floor(requested))
    : SUMMARY_TIMEOUT_MS
  const signal = combineSignals([lifetimeSignal, AbortSignal.timeout(timeoutMs)])
  const system = `你是 DSH 的任务完成通知文案助手。请根据用户请求和助手的最终回复，用一句不超过 ${SUMMARY_MAX_CHARS} 个汉字的中文，简洁说明这一轮完成了什么。只输出这一句话，不要引号、不要换行、不要分点列举。`
  const prompt = `用户请求：\n${clipText(input.userText, 4_000)}\n\n助手最终回复：\n${clipText(input.assistantText, 4_000)}`
  const call = await llm.prepareCall({
    provider: input.route.provider,
    model: input.route.model,
    maxTokens: 512,
  }, signal, (controls, model) => {
    const efforts = model?.reasoning?.efforts
    if (!Array.isArray(efforts) || efforts.length === 0) return controls
    const chosen = efforts.find(effort => effort?.id === 'minimal')
      ?? efforts.find(effort => effort?.id === 'low')
      ?? efforts[0]
    return chosen?.id ? { ...controls, reasoningEffort: chosen.id } : controls
  })
  const generateOptions = {
    ...call.config,
    system,
    messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
    sessionId: input.session?.id,
    signal,
  }
  let output = ''
  try {
    for await (const chunk of call.stream(generateOptions)) {
      if (chunk.type === 'text-delta') {
        output += chunk.text
      } else if (chunk.type === 'finish') {
        if (chunk.reason?.kind === 'error') {
          throw new Error(chunk.reason.failure?.message ?? '模型调用失败')
        }
        if (chunk.reason?.kind === 'aborted') throw new Error('模型调用被中止')
      }
    }
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw new Error('摘要生成超时或已取消')
    }
    throw error
  }
  output = plainText(output).replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim()
  if (output === '') throw new Error('摘要为空')
  return clipText(output, SUMMARY_MAX_CHARS)
}

function failureContent(reason) {
  switch (reason?.kind) {
    case 'error':
      return `本轮执行出错：${clipText(plainText(reason.error?.message ?? '未知错误'), FALLBACK_MAX_CHARS)}`
    case 'aborted':
      return '本轮已中止。'
    case 'blocked':
      return '本轮被阻止，任务没有执行。'
    case 'max-tokens':
      return '本轮输出达到上限。'
    case 'interrupted':
      return '本轮被中断。'
    case 'forked':
      return '本轮在分叉处结束。'
    default:
      return `本轮已结束（${reason?.kind ?? '未知原因'}）。`
  }
}

/** Prepare the message sent to every enabled channel. */
export async function prepareNotification(ctx, session, turnEndEvent, settings, lifetimeSignal) {
  const reason = turnEndEvent?.data?.reason ?? { kind: 'completed' }
  const completed = reason.kind === 'completed'
  const info = getTurnContext(session, turnEndEvent)
  const summaryModelMode = normalizeSummaryModelMode(settings?.summaryModelMode)
  let prefix = '【任务完成】'
  let content = ''
  let contentSource
  let summaryStatus = 'not-attempted'
  let summaryError
  let summaryRoute

  if (completed) {
    if (!settings?.aiSummary) {
      summaryStatus = 'disabled'
    } else if (info.assistantText === '') {
      summaryStatus = 'skipped'
    } else {
      summaryStatus = 'failed'
      let routes = []
      try {
        routes = await resolveSummaryRoutes(ctx, {
          mode: summaryModelMode,
          settings,
          sessionRoute: info.route,
        })
      } catch (error) {
        summaryError = error?.message ?? String(error)
      }
      if (routes.length === 0) {
        if (summaryError === undefined) summaryError = '没有可用的摘要模型'
      } else {
        const deadline = Date.now() + SUMMARY_TIMEOUT_MS
        const failures = []
        for (const route of routes) {
          const remaining = deadline - Date.now()
          if (remaining < 500) {
            failures.push(`${route.provider}/${route.model}：摘要总超时`)
            break
          }
          try {
            const summary = await generateSummary(ctx, {
              session,
              route: { provider: route.provider, model: route.model },
              userText: info.userText,
              assistantText: info.assistantText,
            }, lifetimeSignal, { timeoutMs: remaining })
            content = summary
            summaryRoute = { provider: route.provider, model: route.model }
            summaryStatus = 'ok'
            break
          } catch (error) {
            failures.push(`${route.provider}/${route.model}：${error?.message ?? String(error)}`)
          }
        }
        if (summaryStatus !== 'ok') {
          summaryError = failures.join('；') || '摘要生成失败'
        }
      }
      if (summaryStatus !== 'ok') {
        try {
          ctx?.logger?.info?.(`completion-notify: 本轮摘要使用兜底内容：${summaryError ?? '摘要生成失败'}`)
        } catch {
          // logging must never affect notification delivery
        }
      }
    }
    if (summaryStatus !== 'ok') {
      if (info.assistantText !== '') {
        content = clipText(plainText(info.assistantText), FALLBACK_MAX_CHARS)
        contentSource = 'last-reply'
      } else {
        content = '任务完成了'
        contentSource = 'fixed'
      }
    } else {
      contentSource = 'ai-summary'
    }
  } else {
    prefix = reason.kind === 'error' ? '【任务出错】' : '【任务结束】'
    content = failureContent(reason)
    contentSource = 'error'
    summaryStatus = 'not-attempted'
  }
  const sessionName = resolveSessionName(ctx, session, info)
  const time = formatTime(new Date())
  const title = `${prefix}${sessionName}`
  const message = `${title}\n${content}\n时间：${time}`
  return {
    title,
    content,
    message,
    session: sessionName,
    sessionId: String(session?.id ?? ''),
    turn: turnEndEvent?.data?.turn,
    time,
    status: reason.kind,
    contentSource,
    summaryStatus,
    summaryError,
    summaryRoute,
    summaryModelMode,
  }
}

/** Fixed test message used by the settings page test button. */
export function buildTestMessage() {
  const time = formatTime(new Date())
  const title = '【测试】任务完成推送'
  const content = '这是一条测试通知。收到它说明当前通道配置可用。'
  return {
    title,
    content,
    message: `${title}\n${content}\n时间：${time}`,
    session: '测试会话',
    sessionId: 'test',
    turn: 0,
    time,
    status: 'test',
  }
}
