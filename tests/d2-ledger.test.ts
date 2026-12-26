import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createElement, type ContextType, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Adjustment } from '../app/adjustment'
import { Books } from '../app/books'
import { Context } from '../app/workspace'
import { POST } from '../app/api/workspace/route'
import { day } from '../lib/shared'
import { addDay } from '../lib/work'
import {
  bookProducts,
  planningFacts,
  sameFacts,
  summarize,
  taskOffers,
  taskScope,
} from '../lib/ledger'
import { list, read, save } from '../lib/storage'

const cwd = process.cwd(),
  dir = mkdtempSync(join(tmpdir(), 'd2-ledger-'))
process.chdir(dir)
process.env.TELEPITCH_DATA_DIR = dir
after(() => {
  process.chdir(cwd)
  rmSync(dir, { recursive: true, force: true })
})

async function send(op: string, body: object, code = 200) {
  const models = { text: 'local', image: 'local', vision: 'local' }
  const response = await POST(
    new Request('http://localhost/api/workspace', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op, ...body, models }),
    }),
  )
  const payload = await response.json()
  assert.equal(response.status, code, op + ' ' + (payload.error ?? ''))
  return payload.value
}
const ledger = (change: object, code = 200) =>
  send('ledger', { change, token: randomUUID() }, code)
const book = () => ({ orders: list('order'), entries: list('entry') })

// Include the old nav.id as well as the job, as on a restored history entry.
function screen(job: string, child: ReactElement) {
  const value = {
    now: Date.now(),
    nav: {
      page: 'ledger',
      job,
      id: read('job', job).plan!.main,
      example: true,
    },
    space: {
      jobs: list('job'),
      offers: list('offer'),
      revisions: list('revision'),
      book: book(),
      mode: '本地规则',
    },
  } as ContextType<typeof Context>
  return renderToStaticMarkup(createElement(Context.Provider, { value }, child))
}

async function input(vendor: string, price: number, previous?: string) {
  const [id] = await send('intake', {
    vendor,
    previous,
    source: '粘贴文字',
    demo: true,
    raw:
      '中国联通校园卡，月租' +
      price +
      '元，每月60GB全国通用流量。代理佣金330元。',
  })
  const o = read('offer', id)
  await send('confirm', { id, at: o.at, confirmed: true })
  return o.id
}
async function launch(offer: string) {
  const id = await send('draftPlan', {
    goal: {
      ids: [offer],
      name: '迎新联络',
      group: 0,
      days: 3,
      city: '北京',
      start: day(),
      channels: ['新生群'],
      kind: '校园卡新开',
      target: 20,
      budget: 300,
      focus: '',
    },
  })
  await send('launch', {
    id,
    main: offer,
    actions: read('job', id).plan!.actions,
  })
  return id as string
}

test('D2 13 · 换绑后统一整段任务口径，支出只能补录到明确关联的历史版本', async () => {
  const today = day(),
    earlier = addDay(today.slice(0, 8) + '01', -1)
  const old = await input('甲', 29),
    job = await launch(old)
  await ledger({ type: '登记', offer: old, job, count: 10, date: earlier })
  const ids = book()
    .orders.filter((o) => o.job === job)
    .map((o) => o.id)
  await ledger({ type: '核验', ids, status: '有效' })
  const spend = {
    type: '推广支出',
    job,
    date: earlier,
    demo: true,
    reason: '活动投入',
    amount: 240,
  }
  await ledger(spend)
  await send('retire', { id: old })
  const current = await input('乙', 39, old)
  await send('rebind', { id: job, main: current })
  const task = read('job', job)
  const scope = taskScope(task, book(), today)
  assert.deepEqual(scope, { demo: true, job, from: earlier, to: today })
  const summary = summarize(book(), scope),
    facts = planningFacts(task, book())
  assert.deepEqual(
    [summary.count, summary.valid, summary.spent],
    [10, 10, 24000],
  )
  assert.deepEqual([facts.reported, facts.valid, facts.spent], [10, 10, 24000])
  const ui = screen(job, createElement(Books))
  assert.match(ui, /10 \/ 10/)
  assert.match(ui, /推广 ¥240/)
  assert.match(ui, /（历史）/)
  assert.match(ui, /（当前）/)
  assert.deepEqual(
    taskOffers({ ...task, offerHistory: undefined }, book()),
    new Set([old, current]),
  )
  const unrelated = await input('丙', 49)
  const before = book()
  await ledger(spend, 422)
  await ledger({ ...spend, offer: unrelated }, 422)
  await ledger({ ...spend, offer: old, demo: false }, 422)
  await ledger({ ...spend, offer: old, job: undefined }, 422)
  await ledger({ ...spend, offer: current, id: ids[0], job: undefined }, 422)
  assert.deepEqual(book(), before)
  await ledger({ ...spend, offer: old, amount: 10 })
  await ledger({ ...spend, offer: current, date: today, amount: 20 })
  const first = summarize(book(), { ...scope, offer: old, vendor: '甲' })
  const second = summarize(book(), { ...scope, offer: current, vendor: '乙' })
  assert.deepEqual(
    [first.count, first.spent, second.count, second.spent],
    [10, 25000, 0, 2000],
  )
  assert.equal(summarize(book(), scope).spent, 27000)
  const products = bookProducts(book(), list('offer'), true, task)
  assert.equal(products.get(old)?.revision, 1)
  assert.equal(products.get(current)?.revision, 2)
  assert.equal(products.has(unrelated), false)
  assert.equal(
    bookProducts(book(), list('offer'), true).get(current)?.vendor,
    '乙',
  )
})

test('D2 13 · 换绑前无报单、无已完成动作也能定位原政策补费用', async () => {
  const old = await input('甲', 29),
    job = await launch(old)
  await send('retire', { id: old })
  const current = await input('乙', 39, old)
  await send('rebind', { id: job, main: current })
  const task = read('job', job)
  assert.deepEqual(taskOffers(task, book()), new Set([old, current]))
  await ledger({
    type: '推广支出',
    job,
    date: day(),
    demo: true,
    reason: '地推物料',
    amount: 20,
    offer: old,
  })
  const r = summarize(book(), {
    ...taskScope(task, book(), day()),
    offer: old,
    vendor: '甲',
  })
  assert.equal(r.spent, 2000)
})

test('D2 14 · 最新单量、核验状态和预算决定建议可否接受，旧建议可放弃', async () => {
  const offer = await input('甲', 29),
    job = await launch(offer)
  const reg = { type: '登记', job, offer, date: day(), count: 10 }
  await ledger(reg)
  const ids = book()
    .orders.filter((o) => o.job === job)
    .map((o) => o.id)
  await ledger({ type: '核验', ids, status: '有效' })
  const args = { id: job, feedback: '有同学问提前注销的费用' }
  const before = read('job', job)
  const r = await send('adjust', args)
  assert.match(r.reason, /有效 10 单/)
  assert.ok(sameFacts(r.facts, planningFacts(before, book())))
  await ledger({ type: '核验', ids, status: '无效' })
  assert.ok(!sameFacts(r.facts, planningFacts(before, book())))
  const ui = screen(job, createElement(Adjustment, { job: before }))
  assert.match(ui, /建议已失效/)
  assert.match(ui, /<button disabled="" class="primary">接受调整/)
  await send('decide', { id: r.id, accept: true }, 422)
  assert.deepEqual(read('job', job), before)
  // Reverting the same cohort does not revalidate an outdated decision.
  await ledger({ type: '核验', ids, status: '有效' })
  await send('decide', { id: r.id, accept: true }, 422)
  await send('decide', { id: r.id, accept: false })
  const next = await send('adjust', args)
  await ledger(reg)
  await send('decide', { id: next.id, accept: true }, 422)
  await send('decide', { id: next.id, accept: false })
  const budget = await send('adjust', args)
  save('job', { ...before, goal: { ...before.goal, budget: 100 } })
  await send('decide', { id: budget.id, accept: true }, 422)
  await send('decide', { id: budget.id, accept: false })
  const legacy = await send('adjust', args)
  save('revision', { ...legacy, facts: undefined })
  await send('decide', { id: legacy.id, accept: true }, 422)
  await send('decide', { id: legacy.id, accept: false })
  const valid = await send('adjust', args)
  await ledger({ ...reg, job: undefined })
  await send('decide', { id: valid.id, accept: true })
  assert.equal(read('revision', valid.id).status, '已应用')
})
