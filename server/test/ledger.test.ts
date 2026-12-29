import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { answer, organization, type Org, person, platform, type Platform } from './helpers.ts'

let p: Platform, o: Org, id: string
beforeAll(async () => { p = await platform() }, 60_000)
afterAll(() => p.close())
beforeEach(async () => {
  o = await organization(p)
  await answer(p, o, await person(p), { offers: true, analytics: false })
  id = (await p.ctx.db.query('SELECT id FROM orgs WHERE name = $1', [o.name])).rows[0]!.id
})
const check = () => p.ok('POST', '/org/history/verify', o.token)
/** Someone with full control of the database switches the protection off and edits rows. */
const tamper = (sql: string) => p.ctx.db.asOwner(`ALTER TABLE ledger DISABLE TRIGGER USER; ${sql}; ALTER TABLE ledger ENABLE TRIGGER USER;`)

test('a clean history passes', async () => expect((await check()).ok).toBe(true))
test('the service itself cannot change or delete an entry', async () => {
  await expect(p.ctx.db.query('UPDATE ledger SET type = $1', ['x'])).rejects.toThrow(/permission denied/)
  await expect(p.ctx.db.query('DELETE FROM ledger')).rejects.toThrow(/permission denied/)
  await expect(p.ctx.db.asOwner('DELETE FROM ledger')).rejects.toThrow(/append-only/)
})
describe('tampering is found, with its position', () => {
  test.each([
    ['an edited entry', `UPDATE ledger SET payload = jsonb_set(payload, '{language}', '"xx"') WHERE org_id = '%' AND seq = 7`, 7, 'changed_entry'],
    ['a removed entry', `DELETE FROM ledger WHERE org_id = '%' AND seq = 4`, 4, 'missing_entry'],
    ['a removed entry with the rest renumbered', `DELETE FROM ledger WHERE org_id = '%' AND seq = 4; UPDATE ledger SET seq = seq - 1 WHERE org_id = '%' AND seq = 5; UPDATE ledger SET seq = seq - 1 WHERE org_id = '%' AND seq = 6; UPDATE ledger SET seq = seq - 1 WHERE org_id = '%' AND seq = 7; UPDATE ledger SET seq = seq - 1 WHERE org_id = '%' AND seq = 8`, 4, 'broken_link'],
    ['two swapped entries', `UPDATE ledger SET seq = 999 WHERE org_id = '%' AND seq = 3; UPDATE ledger SET seq = 3 WHERE org_id = '%' AND seq = 4; UPDATE ledger SET seq = 4 WHERE org_id = '%' AND seq = 999`, 3, 'broken_link'],
  ])('%s', async (_n, sql, badPosition, problem) => {
    await tamper(sql.replaceAll('%', id))
    expect(await check()).toMatchObject({ ok: false, badPosition, problem })
  })
})
test('a checkpoint reveals entries cut off the end, which links alone cannot', async () => {
  const cut = () => tamper(`DELETE FROM ledger WHERE org_id = '${id}' AND seq = (SELECT max(seq) FROM ledger WHERE org_id = '${id}')`)
  await cut()
  expect((await check()).ok).toBe(true) // the known limit of a hash chain
  await p.ok('POST', '/org/history/checkpoint', o.token)
  expect((await check()).checkpoint.position).toBeGreaterThan(0)
  await cut()
  expect(await check()).toMatchObject({ ok: false, problem: 'cut_off' })
})
test('many answers at once still make one unbroken chain', async () => {
  const people = await Promise.all(Array.from({ length: 8 }, () => person(p)))
  await Promise.all(people.map((who) => answer(p, o, who, { offers: true, analytics: true })))
  expect((await check()).ok).toBe(true)
})
