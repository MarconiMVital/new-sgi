import 'server-only'
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import {
  AccessError,
  code,
  cookieName,
  destination,
  handle,
  login,
  messages,
  platformLogin,
  requestCode,
  savePassword,
} from './contracts'
import { db } from './database'
import { makeChallenges } from './challenges'
import { makeSessions } from './sessions'

export const sessions = makeSessions(db)
const flows = makeChallenges(db)
const privateHeaders = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' }
const empty = z.strictObject({})
const options = { httpOnly: true, secure: true, sameSite: 'lax' as const, path: '/' }
function result(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: privateHeaders })
}
function fail() {
  throw new AccessError('ACTION_FORBIDDEN')
}
export async function readJsonBody(r: Request, maxBytes = 16_384) {
  if (r.headers.get('content-type')?.split(';')[0] !== 'application/json')
    throw new AccessError('INVALID_INPUT')
  const reader = r.body?.getReader()
  if (!reader) throw new AccessError('INVALID_INPUT')
  const decoder = new TextDecoder()
  let body = ''
  let length = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (value.length + length > maxBytes) {
      await reader.cancel()
      throw new AccessError('INVALID_INPUT')
    }
    body += decoder.decode(value, { stream: true })
    length += value.length
  }
  try {
    return JSON.parse(body + decoder.decode()) as unknown
  } catch {
    throw new AccessError('INVALID_INPUT')
  }
}
function stream(
  req: Request,
  sid: string,
  subject: string,
  token: string,
  context: string,
  platform: boolean,
) {
  const abort = new AbortController()
  let stop: () => void = () => abort.abort()
  const events = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder()
      let timer: ReturnType<typeof setTimeout>
      function close() {
        if (abort.signal.aborted) return
        abort.abort()
        clearTimeout(timer)
        req.signal.removeEventListener('abort', close)
        controller.close()
      }
      stop = () => {
        abort.abort()
        clearTimeout(timer)
        req.signal.removeEventListener('abort', close)
      }
      if (req.signal.aborted) {
        close()
        return
      }
      req.signal.addEventListener('abort', close, { once: true })
      const poll = async () => {
        if (abort.signal.aborted) return
        // Uma única consulta verifica a sessão e sinaliza a revisão da autorização.
        const live = await (
          platform ? sessions.active(sid, subject) : sessions.rightsRevision(sid, subject)
        ).catch(() => undefined)
        if (abort.signal.aborted) return
        if (live === undefined) {
          close()
          return
        }
        const suspended =
          !live && !platform && (await sessions.suspended(token, context).catch(() => false))
        if (abort.signal.aborted) return
        const detail = suspended
          ? { reason: 'suspended' }
          : typeof live === 'string'
            ? { permissions_revision: live }
            : {}
        const data = JSON.stringify(detail)
        controller.enqueue(
          encoder.encode(`event: ${live ? 'verified' : 'revoked'}\ndata: ${data}\n\n`),
        )
        if (live) timer = setTimeout(() => void poll(), 1000)
        else close()
      }
      void poll()
    },
    cancel() {
      stop()
    },
  })
  return new Response(events, {
    headers: { ...privateHeaders, 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' },
  })
}
export async function authRoute(request: NextRequest, segments: string[]) {
  try {
    const post = request.method === 'POST',
      platform = segments[0] === 'platform'
    const path = (platform ? segments.slice(1) : segments).join('/')
    const origin = process.env.SGI_APP_ORIGIN
    if (
      post &&
      (!origin ||
        request.headers.get('origin') !== origin ||
        (request.headers.get('host') ?? request.nextUrl.host) !== new URL(origin).host)
    )
      fail()
    if (
      Array.from(request.nextUrl.searchParams.keys()).some(
        (k) => path !== 'me/events' || k !== 'context',
      )
    )
      throw new AccessError('INVALID_INPUT')
    const input = post ? await readJsonBody(request) : undefined
    const ip =
      process.env.VERCEL === '1'
        ? (request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown')
        : 'local'
    const session = request.cookies.get(cookieName(platform))?.value
    const change = !platform && path.startsWith('auth/change-login/')
    const grantCookie = change ? 'sgi_change_setup' : 'sgi_setup'
    const passwordPath = change ? '/api/v1/auth/change-login/password' : '/api/v1/auth/password'
    function credential() {
      if (!session || !handle.safeParse(session).success) throw new AccessError('AUTH_REQUIRED')
      return session
    }
    const context = () => z.uuid().parse(request.headers.get('x-sgi-context'))
    if (post && path === 'auth/login') {
      const d = platform ? platformLogin.parse(input) : login.parse(input)
      const answer = await flows.signIn(
        'company_code' in d ? String(d.company_code) : null,
        d.email,
        d.password,
        ip,
      )
      if (answer.kind === 'challenge') return result(answer, 202)
      const res = result({ kind: 'session', destination: destination(answer.role) })
      res.cookies.set(cookieName(platform), answer.token, options)
      return res
    }
    if (post && !platform && path === 'auth/challenges') {
      const d = requestCode.parse(input)
      return result(await flows.start(d.purpose, d.company_code, d.email, ip), 202)
    }
    const match = /^auth\/challenges\/([\w-]{43})\/(verify|resend|cancel)$/.exec(path)
    const changeAction = change && /^auth\/change-login\/(verify|resend)$/.exec(path)?.[1]
    if (post && (match?.[1] || changeAction)) {
      const token = changeAction ? handle.parse(request.headers.get('x-sgi-attempt')) : match![1]!
      const action = changeAction || match?.[2]
      const scope = changeAction ? 'change_login' : platform
      if (action === 'cancel') {
        empty.parse(input)
        return result(await flows.cancel(token, platform))
      }
      if (action === 'resend') {
        empty.parse(input)
        return result(await flows.resend(token, scope, ip), 202)
      }
      const d = z.strictObject({ code }).parse(input),
        answer = await flows.verify(token, d.code, scope)
      if (answer.kind === 'password') {
        const res = result({ kind: 'password' })
        res.cookies.set(grantCookie, answer.grant, {
          ...options,
          path: passwordPath,
          maxAge: 300,
        })
        return res
      }
      if (answer.kind === 'session') {
        const res = result({ kind: 'session', destination: destination(answer.role) })
        res.cookies.set(cookieName(platform), answer.token, options)
        return res
      }
      return result(answer)
    }
    if (post && !platform && (path === 'auth/password' || path === 'auth/change-login/password')) {
      const d = savePassword.parse(input),
        g = handle.safeParse(request.cookies.get(grantCookie)?.value)
      const attempt = handle.safeParse(request.headers.get('x-sgi-attempt'))
      if (!g.success || !attempt.success) throw new AccessError('CHALLENGE_INVALID')
      const res = result(
        await flows.save(g.data, attempt.data, d.password, change ? 'change_login' : false),
      )
      res.cookies.set(grantCookie, '', { ...options, path: passwordPath, maxAge: 0 })
      return res
    }
    if (post && path === 'auth/logout') {
      empty.parse(input)
      await sessions.logout(credential(), platform, context())
      const res = result({ kind: 'done' })
      res.cookies.set(cookieName(platform), '', { ...options, maxAge: 0 })
      return res
    }
    if ((!post && (path === 'me' || path === 'me/events')) || (post && path === 'me/activity')) {
      if (post) empty.parse(input)
      const expected =
        path === 'me/events'
          ? z.uuid().parse(request.nextUrl.searchParams.get('context'))
          : post || request.headers.has('x-sgi-context')
            ? context()
            : undefined
      const token = credential()
      async function explainDenial(error: unknown): Promise<never> {
        if (
          expected &&
          !platform &&
          error instanceof AccessError &&
          error.code === 'AUTH_REQUIRED' &&
          (await sessions.suspended(token, expected))
        )
          throw new AccessError('COMPANY_SUSPENDED')
        throw error
      }
      const s = await sessions.read(token, platform, post, expected).catch(explainDenial)
      if (path === 'me' && !platform)
        return result(await sessions.rights(s.sid, s.subject).catch(explainDenial))
      return path === 'me/events'
        ? stream(request, s.sid, s.subject, token, s.view.context, platform)
        : result(s.view)
    }
    if (post && path === 'auth/refresh') {
      empty.parse(input)
      return result((await sessions.read(credential(), platform, false, context())).view)
    }
    return result({ code: 'NOT_FOUND' }, 404)
  } catch (error) {
    const e =
      error instanceof AccessError
        ? error
        : new AccessError(error instanceof z.ZodError ? 'INVALID_INPUT' : 'UNAVAILABLE')
    const res = result({ code: e.code, message: messages[e.code] }, e.status)
    if (e.retryAfter) res.headers.set('Retry-After', String(e.retryAfter))
    return res
  }
}
