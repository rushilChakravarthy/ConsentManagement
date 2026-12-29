import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { calculateJwkThumbprint, exportJWK, generateKeyPair, importJWK, type JWK, SignJWT, jwtVerify } from 'jose'

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url')

const COST = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
const derive = (password: string, salt: string) =>
  new Promise<Buffer>((ok, no) => scrypt(password.normalize('NFKC'), salt, 32, COST, (e, k) => (e ? no(e) : ok(k))))

export async function hashPassword(password: string) {
  const salt = randomToken(16)
  return `scrypt$${salt}$${(await derive(password, salt)).toString('base64url')}`
}
const dummy = hashPassword(randomToken())
/** Takes the same time whether or not the account exists. */
export async function checkPassword(password: string, stored: string | undefined) {
  const [, salt, hash] = (stored ?? (await dummy)).split('$')
  const same = timingSafeEqual(await derive(password, salt!), Buffer.from(hash!, 'base64url'))
  return same && stored !== undefined
}

/** JSON with sorted keys, so the same value always has the same hash. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`
  if (v && typeof v === 'object')
    return `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(',')}}`
  return JSON.stringify(v ?? null)
}

export interface Signer {
  jwks: { keys: JWK[] }
  sign(claims: Record<string, unknown>, o: { audience: string; issuedAt: Date; expiresAt?: Date; type: string }): Promise<string>
  verify(token: string, o: { audience: string; type: string; now: Date }): Promise<Record<string, any>>
}

/** Ed25519 key from SIGNING_KEY_JWK, or a file that is created on first use in development. */
export async function loadSigner(issuer: string, o: { jwk?: string | undefined; file?: string | undefined }): Promise<Signer> {
  let jwk: JWK
  if (o.jwk) jwk = JSON.parse(o.jwk)
  else if (o.file && existsSync(o.file)) jwk = JSON.parse(readFileSync(o.file, 'utf8'))
  else {
    jwk = await exportJWK((await generateKeyPair('EdDSA', { extractable: true })).privateKey)
    if (o.file) {
      mkdirSync(dirname(o.file), { recursive: true })
      writeFileSync(o.file, JSON.stringify(jwk), { mode: 0o600 })
    }
  }
  const { d: _private, ...pub } = jwk
  const kid = await calculateJwkThumbprint(pub)
  const privateKey = await importJWK(jwk, 'EdDSA')
  const publicKey = await importJWK(pub, 'EdDSA')
  return {
    jwks: { keys: [{ ...pub, kid, alg: 'EdDSA', use: 'sig' }] },
    sign(claims, { audience, issuedAt, expiresAt, type }) {
      const s = (d: Date) => Math.floor(d.getTime() / 1000)
      const jwt = new SignJWT(claims).setProtectedHeader({ alg: 'EdDSA', kid, typ: type })
        .setIssuer(issuer).setAudience(audience).setIssuedAt(s(issuedAt)).setJti(randomToken(12))
      if (expiresAt) jwt.setExpirationTime(s(expiresAt))
      return jwt.sign(privateKey)
    },
    async verify(token, { audience, type, now }) {
      return (await jwtVerify(token, publicKey, { issuer, audience, typ: type, currentDate: now, algorithms: ['EdDSA'] })).payload
    },
  }
}
