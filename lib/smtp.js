/**
 * Minimal ESMTP client using Node built-ins: implicit TLS or STARTTLS,
 * AUTH LOGIN/PLAIN, MAIL/RCPT/DATA, and a UTF-8 base64 plain-text body.
 * It exists so the plugin needs no external mail dependency for a linked
 * local directory install.
 */
import net from 'node:net'
import tls from 'node:tls'
import os from 'node:os'
import { randomUUID } from 'node:crypto'

export class SmtpError extends Error {
  constructor(message) {
    super(message)
    this.name = 'SmtpError'
  }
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

function ehloName() {
  const raw = os.hostname() || 'localhost'
  const safe = raw.replace(/[^A-Za-z0-9.-]/g, '-')
  return safe === '' ? 'localhost' : safe
}

function wrapBase64(text) {
  return (Buffer.from(text, 'utf8').toString('base64').match(/.{1,76}/g) ?? []).join('\r\n')
}

function dotStuff(text) {
  return text.split('\r\n').map(line => (line.startsWith('.') ? `.${line}` : line)).join('\r\n')
}

function buildMessage({ from, to, subject, text }) {
  const domain = String(from).split('@').pop().replace(/[^A-Za-z0-9.-]/g, '') || 'localhost'
  const headers = [
    `From: ${from}`,
    `To: ${to.join(', ')}`,
    `Subject: =?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${randomUUID()}@${domain}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
  ]
  return `${headers.join('\r\n')}\r\n\r\n${wrapBase64(text)}`
}

function expect(response, codes, label) {
  const accepted = Array.isArray(codes) ? codes : [codes]
  if (!accepted.includes(response.code)) {
    throw new SmtpError(`SMTP ${label}失败（${response.code}）：${response.lines.join(' ')}`)
  }
}

class SmtpSession {
  constructor(socket) {
    this.socket = socket
    this.lines = []
    this.buffer = ''
    this.waiters = []
    this.error = undefined
    this.onData = chunk => {
      this.buffer += chunk.toString('utf8')
      let index
      while ((index = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, index).replace(/\r$/, '')
        this.buffer = this.buffer.slice(index + 1)
        this.lines.push(line)
      }
      this.flush()
    }
    this.onError = error => this.fail(error)
    this.onClose = () => this.fail(new SmtpError('SMTP 连接已关闭'))
    socket.on('data', this.onData)
    socket.on('error', this.onError)
    socket.on('close', this.onClose)
    socket.setTimeout(15_000, () => socket.destroy(new SmtpError('SMTP 操作超时')))
  }

  detach() {
    this.socket.removeListener('data', this.onData)
    this.socket.removeListener('error', this.onError)
    this.socket.removeListener('close', this.onClose)
    this.socket.setTimeout(0)
  }

  fail(error) {
    if (this.error) return
    this.error = error instanceof Error ? error : new SmtpError(String(error))
    for (const waiter of this.waiters.splice(0)) waiter.reject(this.error)
  }

  flush() {
    if (this.error) return
    while (this.waiters.length > 0) {
      let end = -1
      for (let index = 0; index < this.lines.length; index += 1) {
        if (/^\d{3} /.test(this.lines[index])) {
          end = index
          break
        }
      }
      if (end < 0) return
      const responseLines = this.lines.splice(0, end + 1)
      const code = Number(responseLines[0].slice(0, 3))
      if (!Number.isFinite(code)) {
        this.fail(new SmtpError(`SMTP 响应格式错误：${responseLines[0]}`))
        return
      }
      const waiter = this.waiters.shift()
      waiter.resolve({ code, lines: responseLines })
    }
  }

  readResponse() {
    if (this.error) return Promise.reject(this.error)
    return new Promise((resolve, reject) => {
      this.waiters.push({ resolve, reject })
      this.flush()
    })
  }

  command(line) {
    this.socket.write(`${line}\r\n`)
    return this.readResponse()
  }

  writeRaw(text) {
    this.socket.write(text)
  }
}

function waitForConnect(socket, event, signal, timeoutMs = 10_000) {
  return new Promise((resolve, reject) => {
    let settled = false
    const cleanup = () => {
      clearTimeout(timer)
      socket.removeListener(event, onReady)
      socket.removeListener('error', onError)
      signal?.removeEventListener('abort', onAbort)
    }
    const finish = (callback, value) => {
      if (settled) return
      settled = true
      cleanup()
      callback(value)
    }
    const onReady = () => finish(resolve, socket)
    const onError = error => finish(reject, new SmtpError(error?.message ?? String(error)))
    const onAbort = () => {
      socket.destroy()
      finish(reject, new SmtpError('邮件发送已取消或超时'))
    }
    const timer = setTimeout(() => {
      socket.destroy()
      finish(reject, new SmtpError('连接 SMTP 服务器超时'))
    }, timeoutMs)
    socket.once(event, onReady)
    socket.once('error', onError)
    signal?.addEventListener('abort', onAbort, { once: true })
    if (signal?.aborted) onAbort()
  })
}

function connectionCapabilities(lines) {
  return lines.map(line => (line.length > 4 ? line.slice(4) : '')).filter(Boolean)
}

async function readCapabilities(session) {
  const response = await session.command(`EHLO ${ehloName()}`)
  expect(response, 250, 'EHLO ')
  return connectionCapabilities(response.lines)
}

function authMechanisms(capabilities) {
  for (const cap of capabilities) {
    const match = /^AUTH[ =](.*)$/i.exec(cap)
    if (match) return match[1].toUpperCase().split(/\s+/).filter(Boolean)
  }
  return undefined
}

async function authenticate(session, capabilities, username, password) {
  const mechanisms = authMechanisms(capabilities)
  if (!mechanisms || mechanisms.length === 0) return
  if (mechanisms.includes('LOGIN')) {
    let response = await session.command('AUTH LOGIN')
    expect(response, 334, 'AUTH LOGIN ')
    response = await session.command(Buffer.from(username, 'utf8').toString('base64'))
    expect(response, 334, 'AUTH LOGIN 用户名')
    response = await session.command(Buffer.from(password, 'utf8').toString('base64'))
    expect(response, 235, 'AUTH LOGIN 密码')
    return
  }
  if (mechanisms.includes('PLAIN')) {
    const token = Buffer.from(`\u0000${username}\u0000${password}`, 'utf8').toString('base64')
    const response = await session.command(`AUTH PLAIN ${token}`)
    expect(response, 235, 'AUTH PLAIN ')
    return
  }
  throw new SmtpError(`SMTP 服务器只提供不支持的认证方式：${mechanisms.join(', ')}`)
}

/**
 * Send one plain-text email.
 * @param {object} options - host, port, secure, username, password, from, to, subject, text
 * @param {AbortSignal} [lifetimeSignal] - plugin lifetime cancellation
 */
export async function sendSmtpMail(options, lifetimeSignal) {
  const { host, port, secure, username, password, from, to, subject, text } = options
  const signal = combineSignals([lifetimeSignal, AbortSignal.timeout(30_000)])
  let socket
  let session
  const onAbort = () => {
    try {
      socket?.destroy(new SmtpError('邮件发送已取消或超时'))
    } catch {
      // ignore socket destruction failures
    }
  }
  try {
    if (signal?.aborted) throw new SmtpError('邮件发送已取消或超时')
    signal?.addEventListener('abort', onAbort, { once: true })
    socket = secure
      ? tls.connect({ host, port, servername: host })
      : net.connect({ host, port })
    await waitForConnect(socket, secure ? 'secureConnect' : 'connect', signal)
    session = new SmtpSession(socket)
    let response = await session.readResponse()
    expect(response, 220, '连接')
    let capabilities = await readCapabilities(session)

    if (!secure && capabilities.some(capability => /^STARTTLS\b/i.test(capability))) {
      response = await session.command('STARTTLS')
      expect(response, 220, 'STARTTLS ')
      const plainSocket = session.socket
      session.detach()
      socket = tls.connect({ socket: plainSocket, servername: host })
      await waitForConnect(socket, 'secureConnect', signal)
      session = new SmtpSession(socket)
      capabilities = await readCapabilities(session)
    }

    await authenticate(session, capabilities, username, password)
    response = await session.command(`MAIL FROM:<${from}>`)
    expect(response, 250, 'MAIL FROM ')
    for (const address of to) {
      response = await session.command(`RCPT TO:<${address}>`)
      expect(response, [250, 251], 'RCPT TO ')
    }
    response = await session.command('DATA')
    expect(response, 354, 'DATA ')
    const message = dotStuff(buildMessage({ from, to, subject, text }))
    session.writeRaw(`${message}\r\n.\r\n`)
    response = await session.readResponse()
    expect(response, 250, '发送邮件内容')

    try {
      response = await session.command('QUIT')
      if (response.code !== 221) {
        // QUIT failures do not change the accepted message
      }
    } catch {
      // QUIT is best-effort
    }
    session.detach()
    socket.on('error', () => {})
    socket.end()
  } catch (error) {
    try {
      session?.detach()
    } catch {
      // ignore detach failures
    }
    try {
      socket?.destroy()
    } catch {
      // ignore destroy failures
    }
    if (error instanceof SmtpError) throw error
    throw new SmtpError(error?.message ?? String(error))
  } finally {
    signal?.removeEventListener('abort', onAbort)
  }
}
