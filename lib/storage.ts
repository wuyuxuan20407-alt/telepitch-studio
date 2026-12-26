import type { Order, Entry } from './ledger'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { reviewedView } from './intake'
import {
  type Offer,
  type Job,
  type Material,
  stateOf,
  policyHeads,
} from './work'

function connect() {
  const dir =
    process.env.TELEPITCH_DATA_DIR || join(process.cwd(), '.telepitch')
  mkdirSync(dir, { recursive: true })
  const db = new DatabaseSync(join(dir, 'studio.sqlite'))
  db.exec(
    'PRAGMA busy_timeout = 3000; CREATE TABLE IF NOT EXISTS records (kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(kind,id));',
  )
  db.exec(
    'CREATE TABLE IF NOT EXISTS studio_cache (id TEXT PRIMARY KEY, expires INTEGER NOT NULL, data TEXT NOT NULL)',
  )
  return db
}
let store: DatabaseSync | undefined
const db = () => (store ??= connect())
type RecordTypes = {
  artwork: Omit<import('./studio').Piece, 'bg'> & { id: string }
  backdrop: { id: string; data: string }
  favorite: { id: string; liked: boolean }
  order: Order
  entry: Entry
  mutation: { id: string; request: string }
  revision: import('./changes').Revision
  offer: Offer
  job: Job
  material: Omit<Material, 'bg'> & {
    id: string
    offer: string
    task?: string
    channel: string
    index?: number
  }
}
export function save<K extends keyof RecordTypes>(
  kind: K,
  item: RecordTypes[K],
) {
  db()
    .prepare('INSERT OR REPLACE INTO records(kind,id,data) VALUES(?,?,?)')
    .run(kind, item.id, JSON.stringify(item))
  return item
}
export function read<K extends keyof RecordTypes>(
  kind: K,
  id: string,
): RecordTypes[K] {
  const r = db()
    .prepare('SELECT data FROM records WHERE kind=? AND id=?')
    .get(kind, id)
  if (!r) throw Error('没有找到记录，请刷新后重试。')
  return JSON.parse(String(r.data))
}
export function list<K extends keyof RecordTypes>(kind: K): RecordTypes[K][] {
  return db()
    .prepare('SELECT data FROM records WHERE kind=? ORDER BY rowid DESC')
    .all(kind)
    .map((r) => JSON.parse(String(r.data)))
}
export function offerList() {
  const items = list('offer')
  const heads = policyHeads(items)
  return items.map((o) =>
    heads.get(o.id) === o
      ? reviewedView(o)
      : { ...o, status: '已替代' as const },
  )
}
export function requireLatest(id: string) {
  const o = read('offer', id)
  if (policyHeads(list('offer')).get(id)?.id !== id)
    throw Error('已有后续版本，请从政策库打开最新版。')
  return reviewedView(o)
}
export function valid(id: string) {
  const o = requireLatest(id)
  if (o.status === '需复核') throw Error(o.review.blocks[0])
  if (stateOf(o, Date.now()) !== '已确认')
    throw Error('政策已过期或被替代，请重新选择并确认。')
  return o
}

// Synchronous operations only: never hold the write lock across a model call.
export function transact<T>(fn: () => T) {
  const sql = db()
  sql.exec('BEGIN IMMEDIATE')
  try {
    const value = fn()
    sql.exec('COMMIT')
    return value
  } catch (e) {
    sql.exec('ROLLBACK')
    throw e
  }
}
export function insert(
  kind: 'order' | 'entry' | 'mutation',
  item: Order | Entry | RecordTypes['mutation'],
) {
  db()
    .prepare('INSERT INTO records(kind,id,data) VALUES(?,?,?)')
    .run(kind, item.id, JSON.stringify(item))
}
export function mutation(id: string) {
  const row = db()
    .prepare("SELECT data FROM records WHERE kind='mutation' AND id=?")
    .get(id)
  return row ? (JSON.parse(String(row.data)).request as string) : undefined
}

// Temporary plans and candidate images never enter the workspace snapshot.
// Remove expired data on use, without a background job or an upload endpoint.
export function stage(id: string, value: unknown, ttl = 86400000) {
  const now = Date.now()
  db().prepare('DELETE FROM studio_cache WHERE expires<=?').run(now)
  db()
    .prepare('INSERT INTO studio_cache VALUES(?,?,?)')
    .run(id, now + ttl, JSON.stringify(value))
}
export function staged<T>(id: string): T {
  const row = db()
    .prepare('SELECT data FROM studio_cache WHERE id=? AND expires>?')
    .get(id, Date.now())
  if (!row) throw Error('方案已失效，请重新生成。')
  return JSON.parse(String(row.data))
}

export function discardStage(id: string) {
  db().prepare('DELETE FROM studio_cache WHERE id=?').run(id)
}
