import type { FastifyInstance } from 'fastify'
import type { Ctx } from './context.ts'

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/**
 * Web pages behind the app links. A phone with Consent Keeper installed opens the app
 * instead and never sees these. Without the app, the person is sent to get it, and
 * nothing is granted: the request is still waiting for an answer.
 */
export function pageRoutes(app: FastifyInstance, ctx: Ctx) {
  const { config } = ctx
  const page = (title: string, text: string, path: string) => {
    const link = (href: string, label: string, main = false) => `<a class="${main ? 'main' : ''}" href="${escape(href)}">${label}</a>`
    return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{font:17px/1.5 system-ui;margin:0;background:#f3f6f4;color:#12312b}main{max-width:26rem;margin:12vh auto;padding:1.5rem}h1{font-size:1.6rem;line-height:1.25}
a{display:block;text-align:center;padding:.9rem;border-radius:.75rem;margin:.75rem 0;color:#0b5d47;border:2px solid #0b5d47;font-weight:600;text-decoration:none}a.main{background:#0b5d47;color:#fff}a:focus-visible{outline:3px solid #b35c00;outline-offset:2px}</style>
<main><h1>${title}</h1><p>${text}</p>${link(`consentkeeper://${path}`, 'Open Consent Keeper', true)}${config.installUrl ? link(config.installUrl, 'Get the app') : ''}${config.webAppUrl ? link(`${config.webAppUrl}/${path}`, 'Continue in this browser') : ''}</main></html>`
  }
  const html = (reply: any, s: string) => reply.type('text/html; charset=utf-8')
    .header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'").header('referrer-policy', 'no-referrer').send(s)

  app.get<{ Params: { id: string } }>('/r/:id', async (req, reply) =>
    html(reply, page('Answer in Consent Keeper', 'An app is asking to use your data. You choose in the Consent Keeper app. If you do not have it, install it, then come back and open this link again. Until you answer, nothing is allowed.', `r/${encodeURIComponent(req.params.id)}`)))
  app.get<{ Querystring: { token?: string } }>('/reset', async (req, reply) =>
    html(reply, page('Choose a new password', 'Open this link on the phone where you use Consent Keeper.', `reset?token=${encodeURIComponent(String(req.query.token ?? ''))}`)))

  app.get('/.well-known/assetlinks.json', async () => config.androidFingerprints.length ? [{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: { namespace: 'android_app', package_name: config.androidPackage, sha256_cert_fingerprints: config.androidFingerprints },
  }] : [])
}
