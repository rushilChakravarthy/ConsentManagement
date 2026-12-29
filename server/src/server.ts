import Fastify from 'fastify'
import cors from '@fastify/cors'
import rateLimit from '@fastify/rate-limit'
import type { Ctx } from './context.ts'
import { ApiError } from './errors.ts'
import { authRoutes } from './routes-auth.ts'
import { personRoutes } from './routes-person.ts'
import { orgRoutes } from './routes-org.ts'
import { protocolRoutes } from './routes-protocol.ts'
import { pageRoutes } from './pages.ts'

export async function buildServer(ctx: Ctx, o: { log?: boolean; trustProxy?: boolean } = {}) {
  const app = Fastify({
    // Request lines only. Headers and bodies hold passwords and tokens, so they are never logged.
    logger: o.log ? { serializers: { req: (r) => ({ method: r.method, path: r.url.split('?')[0] }) } } : false,
    trustProxy: o.trustProxy ?? false, bodyLimit: 256 * 1024, ajv: { customOptions: { removeAdditional: false, coerceTypes: false, allErrors: false } },
  })
  // Sign-in uses a header, not cookies, so another website cannot act for a signed-in person.
  await app.register(cors, { origin: true, methods: ['GET', 'POST', 'PUT', 'DELETE'] })
  if (ctx.config.rateLimit) await app.register(rateLimit, { max: 600, timeWindow: '1 minute' })

  app.addHook('onSend', async (_req, reply) => {
    reply.header('x-content-type-options', 'nosniff')
    if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store')
  })
  app.setErrorHandler((err: any, req, reply) => {
    const say = (status: number, code: string, message: string) => reply.code(status).send({ error: { code, message } })
    if (err instanceof ApiError) return say(err.status, err.code, err.message)
    if (err.validation) return say(400, 'invalid_request', readable(err))
    if (err.statusCode === 429) return say(429, 'too_many_requests', 'Too many tries. Wait a minute, then try again.')
    if (err.statusCode >= 400 && err.statusCode < 500) return say(err.statusCode, 'invalid_request', 'The request could not be read.')
    req.log.error({ err: { message: err.message, stack: err.stack } }, 'unexpected error')
    return say(500, 'server_error', 'Something went wrong on our side. Nothing was changed.')
  })
  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: { code: 'not_found', message: 'There is nothing at this address.' } }))

  app.get('/health', async (_req, reply) => {
    try { await ctx.db.query('SELECT 1'); return { ok: true } } catch { return reply.code(503).send({ ok: false }) }
  })
  authRoutes(app, ctx)
  personRoutes(app, ctx)
  orgRoutes(app, ctx)
  protocolRoutes(app, ctx)
  pageRoutes(app, ctx)
  return app
}

function readable(err: any): string {
  const v = err.validation[0], field = (v.instancePath || '').split('/').filter(Boolean).join('.') || v.params?.missingProperty || v.params?.additionalProperty || 'request'
  if (v.keyword === 'required') return `Fill in "${v.params.missingProperty}".`
  if (field.endsWith('password') && v.keyword === 'minLength') return 'Use a password of at least 10 characters.'
  if (field === 'email') return 'Enter a valid email address.'
  return `"${field}" ${v.message}.`
}
