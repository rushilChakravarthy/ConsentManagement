import { readFileSync } from 'node:fs'
import pg from 'pg'
import { PGlite } from '@electric-sql/pglite'

export type Row = Record<string, any>
export interface Sql {
  query(text: string, params?: unknown[]): Promise<{ rows: Row[] }>
}
export interface Db extends Sql {
  tx<T>(fn: (sql: Sql) => Promise<T>): Promise<T>
  /** Runs as the owning role, bypassing consent_app limits. For migrations and tamper tests only. */
  asOwner(text: string): Promise<void>
  close(): Promise<void>
}

const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8')

/** Uses PostgreSQL when a URL is given, otherwise an embedded PostgreSQL (PGlite) in `dir`. */
export async function openDb(opts: { url?: string | undefined; dir?: string | undefined }): Promise<Db> {
  return opts.url ? openPostgres(opts.url) : openEmbedded(opts.dir)
}

async function openPostgres(url: string): Promise<Db> {
  const owner = new pg.Client({ connectionString: url })
  await owner.connect()
  try {
    await owner.query('SELECT pg_advisory_lock(727274)') // one migration at a time
    await owner.query(schema)
    // Managed hosts do not always give the login role membership of roles it creates.
    if (!(await owner.query(`SELECT pg_has_role(current_user, 'consent_app', 'MEMBER') AS ok`)).rows[0].ok)
      await owner.query('GRANT consent_app TO CURRENT_USER')
  } finally {
    await owner.end()
  }
  const pool = new pg.Pool({ connectionString: url, max: 10, options: '-c role=consent_app' })
  pool.on('error', (e) => console.error('database connection lost:', e.message))
  return {
    query: (t, p) => pool.query(t, p as any[]),
    async tx(fn) {
      for (let attempt = 1; ; attempt++) {
        const c = await pool.connect()
        try {
          await c.query('BEGIN')
          const out = await fn({ query: (t, p) => c.query(t, p as any[]) })
          await c.query('COMMIT')
          return out
        } catch (e: any) {
          await c.query('ROLLBACK').catch(() => {})
          if (e?.code !== '40P01' || attempt === 3) throw e // retry only a deadlock
        } finally {
          c.release()
        }
      }
    },
    async asOwner(text) {
      const c = new pg.Client({ connectionString: url })
      await c.connect()
      try { await c.query(text) } finally { await c.end() }
    },
    close: () => pool.end(),
  }
}

async function openEmbedded(dir?: string): Promise<Db> {
  const lite = new PGlite(dir)
  await lite.exec(schema)
  await lite.exec('SET ROLE consent_app')
  return {
    query: (t, p) => lite.query(t, p as any[]) as Promise<{ rows: Row[] }>,
    tx: (fn) => lite.transaction((t) => fn({ query: (q, p) => t.query(q, p as any[]) as Promise<{ rows: Row[] }> })) as Promise<any>,
    async asOwner(text) {
      await lite.exec('RESET ROLE')
      try { await lite.exec(text) } finally { await lite.exec('SET ROLE consent_app') }
    },
    close: () => lite.close(),
  }
}
