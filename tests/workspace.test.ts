import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GET, POST } from '../app/api/workspace/route'
import {
  phone,
  port,
  compareCost,
  outlines,
  addDay,
  type Offer,
  type Space,
  type Goal,
} from '../lib/work'
import { day, samples } from '../lib/shared'
import { splitOffers } from '../lib/intake'
import { lines } from '../lib/recognize'
import { read, save } from '../lib/storage'

// Run the HTTP handlers in an isolated workspace. No model access or user database.
const dir = mkdtempSync(join(tmpdir(), 'telepitch-test-'))
const cwd = process.cwd()
process.chdir(dir)
process.env.TELEPITCH_DATA_DIR = dir
for (const k of Object.keys(process.env))
  if (/^(VISION|LLM|IMAGE)_/.test(k)) delete process.env[k]
after(() => {
  process.chdir(cwd)
  rmSync(dir, { recursive: true, force: true })
})
const snapshot = (): Promise<Space> => GET().json()
async function send(op: string, params: object, code = 200) {
  const r = await POST(
    new Request('http://localhost/api/workspace', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op, ...params }),
    }),
  )
  const result = await r.json()
  assert.equal(r.status, code, op + ' / ' + JSON.stringify(result.error))
  return result.value
}
async function input(raw: string, previous?: string): Promise<Offer[]> {
  const ids: string[] = await send('intake', {
    raw,
    previous,
    source: '电话转述',
    demo: true,
    vendor: '渠道甲',
  })
  return ids.map((id) => read('offer', id))
}
async function confirm(o: Offer, code = 200) {
  await send('confirm', { id: o.id, at: o.at, confirmed: true }, code)
  return read('offer', o.id)
}
const goal = (ids: string[]): Goal => ({
  ids,
  name: '迎新',
  group: 0,
  days: 7,
  city: '北京',
  start: day(),
  channels: ['新生群', '校园墙'],
  kind: '校园卡新开',
  target: 20,
  budget: 300,
  focus: '首次付款压力',
})

test('A · 原始转述缺运营商必须追问，分别认领佣金，补充后重新确认', async () => {
  const [a, b] = await input(phone.replace('北京联通', '北京'))
  assert.deepEqual([a.commission, b.commission], ['330', '430'])
  assert.match(a.review.issues.join(''), /运营商/)
  await confirm(a, 422)
  await send('create', { id: a.id, theme: 'campus' }, 422)
  await send('supplement', { id: a.id, at: a.at, extra: '运营商中国联通' })
  await confirm(a, 422)
  const current = read('offer', a.id)
  await send('confirm', { id: a.id, at: current.at, confirmed: false }, 422)
  const usable = await confirm(current)
  assert.equal(usable.review.plan.price, '500')
  assert.equal(read('offer', b.id).status, '待核对')
  assert.doesNotMatch(usable.terms.join(''), /次日|430/)
})
test('A · 识别跨行表头与佣金，保留缺失条件；拒绝超过五款和归属不明', async () => {
  const cells = [
    ['资费详情', 0.5, 0.1],
    ['佣金价格', 0.85, 0.1],
    ['联通校园卡', 0.05, 0.3],
    ['60G全国流量', 0.25, 0.2],
    ['500元一年', 0.5, 0.2],
    ['330', 0.85, 0.2],
    ['60G全国流量', 0.25, 0.4],
    ['800元两年', 0.5, 0.4],
    ['430', 0.85, 0.4],
  ] as const
  const data = lines(
    cells.map(([text, x, y]) => ({ text, x, y, h: 0.02, score: 1 })),
  )
  const cards = await input(data)
  assert.deepEqual(
    cards.map((o) => o.commission),
    ['330', '430'],
  )
  for (const o of cards) {
    assert.match(o.review.issues.join(''), /付款/)
    assert.match(o.review.issues.join(''), /每月/)
  }
  assert.throws(() => splitOffers(Array(6).fill(port).join('\n')), /分批/)
  assert.throws(() => splitOffers(phone.replace('、430 元', '')), /佣金/)
  await send(
    'ocr',
    { mode: (await snapshot()).vision, image: 'data:image/png;base64,abc' },
    422,
  )
})
test('A · 预算、日期、渠道、地区以及草稿和执行状态', async () => {
  const [a, b] = await Promise.all((await input(phone)).map((o) => confirm(o)))
  const g = goal([b.id, a.id])
  const key = await send('draft', { goal: { ...g, ids: [], channels: [] } })
  assert.equal(read('job', key).plan, undefined)
  for (const patch of [
    { city: '上海' },
    { days: 4 },
    { channels: [] },
    { budget: -1 },
  ])
    await send('draftPlan', { goal: { ...g, ...patch } }, 422)
  const id = await send('draftPlan', { goal: g, id: key })
  const plan = read('job', id).plan!
  assert.equal(plan.main, a.id)
  assert.match(plan.why, /少付 300 元/)
  assert.equal(plan.actions.length, 7)
  const actions = plan.actions
  for (const patch of [
    { cost: 301 },
    { channel: '抖音' },
    { title: '承诺返费' },
  ]) {
    await send(
      'launch',
      {
        id,
        main: a.id,
        actions: [{ ...actions[0], ...patch }, ...actions.slice(1)],
      },
      422,
    )
  }
  actions[0].cost = 50
  await send('launch', { id, main: a.id, actions })
  await send('create', { id: b.id, job: id, index: 0, theme: 'campus' }, 422)
  const art = await send('create', {
    id: a.id,
    job: id,
    index: 0,
    theme: 'campus',
    channel: '微信群',
  })
  assert.equal(read('material', art.version).task, id)
  await send('action', { id, index: 0, done: true, note: '已整理问题' })
  assert.equal(
    (await snapshot()).jobs.find((j) => j.id === id)?.plan?.actions[0].done,
    true,
  )
  await send('draft', { id, goal: g }, 422)
  const short = await send('draftPlan', { goal: { ...g, days: 3, budget: 0 } })
  const s = read('job', short).plan!
  assert.equal(s.actions.length, 3)
  s.actions[0].cost = 0.01
  await send('launch', { id: short, main: a.id, actions: s.actions }, 422)
  const [last] = await input(a.excerpt + '活动截止' + addDay(day(), 2) + '。')
  await confirm(last)
  await send('draftPlan', { goal: goal([last.id]) }, 422)
  await send('retire', { id: a.id })
  await send('action', { id, index: 1, note: '', done: true }, 422)
  await send('rebind', { id, main: b.id })
  assert.equal(read('job', id).plan?.actions[0].offer, a.id)
  assert.equal(read('job', id).plan?.actions[1].offer, b.id)
  await send('create', { id: b.id, job: id, index: 0, theme: 'campus' }, 422)
  assert.equal(read('job', id).plan?.actions[0].note, '已整理问题')
})
test('B · 三套模板和四类文案锁定事实，拒绝旧版本取用和跨政策回答', async () => {
  const [first] = await input(phone)
  const o = await confirm(first),
    id = o.id
  for (const theme of ['campus', 'tech', 'business']) {
    const art = await send('create', {
      id,
      theme,
      price: 9,
      plan: { price: 9 },
    })
    assert.equal(art.copies.length, 4)
    for (const c of art.copies) {
      assert.match(c, /500 元/)
      assert.match(c, /一次性支付/)
      assert.doesNotMatch(c, /330|430|结算|佣金|渠道甲|有效单|激活满|9 元/)
    }
  }
  for (const question of [
    '注销要赔多少钱',
    '电信每月多少流量',
    '两年版多少钱',
    '上海能办吗',
    '首充多少',
    '佣金多少',
  ])
    assert.equal((await send('ask', { id, question })).known, false)
  const reply = await send('ask', { id, question: '每月多少流量' })
  assert.match(reply.evidence.join(''), /60GB/)
  assert.match(outlines(o.review.plan).flat().join(''), /回收/)
  await send('checks', { id, checked: [0, 1] })
  await send('retire', { id })
  for (const op of ['verify', 'ask', 'create', 'checks'])
    await send(op, { id, theme: 'campus', question: '流量', checked: [] }, 422)
  const [next] = await input(o.excerpt, id)
  assert.equal(next.revision, 2)
  assert.deepEqual(next.checks, [])
  assert.equal(read('offer', id).status, '已替代')
})
test('B · 过期和返费拦截，携转费用不齐不算，归属地与原业务须核实', async () => {
  const [trap] = await input(samples[1])
  await confirm(trap, 422)
  const [item] = await input(port)
  const o = await confirm(item),
    p = o.review.plan
  assert.equal(o.commission, '')
  assert.match(outlines(p).flat().join(''), /宽带/)
  assert.doesNotMatch(outlines(p).flat().join(''), /回收/)
  assert.deepEqual(compareCost(p, '69', '0'), {
    old: 828,
    next: 588,
    sum: 588,
    diff: -240,
  })
  assert.equal(compareCost(p, '69', '300')?.diff, 60)
  assert.equal(compareCost(p, '69', ''), null)
  save('offer', {
    ...o,
    review: { ...o.review, plan: { ...p, expiry: Date.now() - 1 } },
  })
  for (const op of ['verify', 'ask', 'create'])
    await send(op, { id: o.id, theme: 'tech', question: '流量' }, 422)
})

test('A/B · 配置模型后保留输出边界，规划和对客润色不发内部结算，故障不返回样例', async (t) => {
  const [first] = await input(phone)
  const o = await confirm(first)
  const cfg = {
    LLM_BASE_URL: 'https://model.invalid/v1',
    LLM_API_KEY: 'local-test',
    LLM_MODEL: 'test-text',
  }
  Object.assign(process.env, cfg)
  t.after(() => {
    for (const k in cfg) delete process.env[k]
  })
  const payloads: string[] = []
  let modelResult: unknown = {
    pick: 0,
    concern: '先问清年费的支付方式',
    approach: ['确认群规', '核实投稿要求'],
    titles: ['发布年费海报', '整理常见问题', '讲解办理须知'],
  }
  t.mock.method(
    globalThis,
    'fetch',
    async (_url: unknown, init: RequestInit) => {
      const body = JSON.parse(String(init.body))
      payloads.push(JSON.stringify(body.messages[1].content))
      return Response.json({
        choices: [{ message: { content: JSON.stringify(modelResult) } }],
      })
    },
  )
  await send('create', { id: o.id, theme: 'campus' }, 422)
  assert.equal(payloads.length, 0)
  const key = await send('draftPlan', {
    online: true,
    goal: { ...goal([o.id]), days: 3 },
  })
  assert.equal(read('job', key).plan?.mode, '文本模型')
  modelResult = {
    title: '青春正当时',
    sub: '与老朋友保持联系',
    intro: '和朋友保持联系',
  }
  const art = await send('create', { online: true, id: o.id, theme: 'campus' })
  assert.match(art.copy, /500 元/)
  modelResult = { title: '永久9元', sub: '联网', intro: '示例' }
  await send('create', { online: true, id: o.id, theme: 'campus' }, 422)
  assert.equal(payloads.length, 3)
  for (const payload of payloads) {
    const item = JSON.parse(payload)
    assert.doesNotMatch(
      JSON.stringify(item.offers || item),
      /渠道甲|佣金|在网为有效单|结算|330元|430元/,
    )
  }
})

import { summarize, tiers, activity, trend, month } from '../lib/ledger'
import { randomUUID } from 'node:crypto'
import { plannedCents } from '../lib/work'
const ledger = (change: object, code = 200, token: string = randomUUID()) =>
  send('ledger', { token, change }, code)
const book = async () => (await snapshot()).book!
test('C · 42 单及逐笔实收、投诉去重、赔付、支出、全额扣回、模拟隔离', async () => {
  const date = day(),
    scope = month(date, true)
  const current = async () => summarize(await book(), scope)
  const token = randomUUID()
  await ledger({ type: '示例' }, 200, token)
  await ledger({ type: '示例' }, 200, token)
  await ledger({ type: '示例' }, 422)
  const s = await current()
  assert.deepEqual(
    [
      s.count,
      s.valid,
      s.pending,
      s.invalid,
      s.settled,
      s.received,
      s.due,
      s.estimate,
    ],
    [42, 36, 4, 2, 28, 924000, 8, 264000],
  )
  assert.equal(new Set(s.orders.map((o) => o.id)).size, 42)
  assert.equal(summarize(await book(), month(date)).count, 0)
  for (const days of [7, 30])
    assert.equal(
      trend(await book(), scope, days).reduce((n, x) => n + x.count, 0),
      42,
    )
  const [a, b] = s.orders.filter((o) => o.settlement === '已结佣')
  const id = a.id
  for (let i = 0; i < 2; i++) await ledger({ type: '异常', id, reason: '投诉' })
  const r = await current()
  assert.deepEqual(
    [r.open, r.complaints, r.net, r.valid, r.settled],
    [1, 1, 924000, 36, 28],
  )
  const money = { type: '赔付', id, date, amount: 100, reason: '投诉' }
  const unique = randomUUID()
  await ledger(money, 200, unique)
  await ledger(money, 200, unique)
  await ledger({ ...money, amount: 101 }, 422, unique)
  await ledger({ type: '关闭', id })
  await ledger({
    type: '推广支出',
    date,
    amount: 200,
    demo: true,
    reason: '地推物料',
  })
  assert.equal((await current()).net, 894000)
  const reverse = {
    type: '扣回',
    id: b.id,
    date,
    amount: 330,
    reason: '上游扣回',
  }
  await ledger({ ...reverse, amount: 300 }, 422)
  await ledger(reverse)
  await ledger(reverse, 422)
  const end = await current()
  assert.deepEqual(
    [end.net, end.due, end.received, end.open, end.reversed],
    [861000, 8, 924000, 0, 1],
  )
  const slice = { ...scope, offer: a.offer, vendor: a.vendor }
  assert.equal(summarize(await book(), slice).excluded, true)
  assert.equal(
    summarize(await book(), { ...slice, vendor: '另一个上游' }).count,
    0,
  )
  const args = { ...slice, target: 50, expected: 60, bonus: 1000 }
  const before = await book()
  const proposal = await send('negotiate', args)
  assert.match(proposal.text, /20,400/)
  assert.match(proposal.text, /19,900/)
  await send('negotiate', { ...args, demo: false }, 422)
  assert.deepEqual(await book(), before)
})
test('C · 整单结算、批处理回滚、旧版佣金快照、跨月扣回与未知金额', async () => {
  const o = await confirm((await input(phone))[0])
  const date = addDay(day().slice(0, 8) + '01', -1)
  const token = randomUUID(),
    batch = { type: '登记', offer: o.id, date, count: 3 }
  await ledger(batch, 200, token)
  await ledger(batch, 200, token)
  const scope = { ...month(date, true), offer: o.id }
  const rows = summarize(await book(), scope).orders
  assert.equal(rows.length, 3)
  const [a, b] = rows.map((o) => o.id)
  await ledger({ type: '核验', ids: [a, a], status: '有效' }, 422)
  await ledger({ type: '核验', ids: [a], status: '有效' })
  const receive = { type: '到账', amount: 320, reason: '上游结佣', date }
  await ledger({ ...receive, ids: [a, b] }, 422)
  assert.equal(summarize(await book(), scope).received, 0)
  await ledger({ type: '核验', ids: [a, b], status: '有效' })
  await ledger({ ...receive, ids: [a, b] })
  await send('retire', { id: o.id })
  await ledger(batch, 422)
  await ledger({
    type: '扣回',
    id: a,
    amount: 320,
    reason: '在网不达标',
    date: day(),
  })
  const last = summarize(await book(), scope)
  assert.equal(last.received, 64000)
  assert.equal(last.returned, 0)
  assert.equal(last.orders[0].rate, 33000)
  const now = summarize(await book(), { ...month(day(), true), offer: o.id })
  assert.equal(now.count, 0)
  assert.equal(now.net, -32000)
  const unknown = await confirm((await input(port))[0])
  await ledger({ type: '登记', date: day(), count: 1, offer: unknown.id })
  const id = (await book()).orders[0].id
  await ledger({ type: '核验', ids: [id], status: '有效' })
  assert.equal(
    summarize(await book(), { ...month(day(), true), offer: unknown.id })
      .unknown,
    1,
  )
})
test('C · 按分试算门槛两侧、维持原收益和负贡献', () => {
  for (const [n, ordinary, all, extra] of [
    [49, 16170, 16170, 16170],
    [50, 16500, 17000, 16500],
    [60, 19800, 20400, 19900],
  ]) {
    assert.deepEqual(tiers(n, 50, 33000, 1000), {
      ordinary: ordinary * 100,
      all: all * 100,
      extra: extra * 100,
    })
  }
  assert.equal(activity(20, 5000, 100, 1000, 0, 100000).maintain, 25)
  assert.equal(activity(20, 5000, 80, 1000, 0, 100000).maintain, 34)
  assert.equal(activity(20, 5000, 20, 1000, 0, 100000).maintain, null)
  assert.equal(activity(20, 5000, 0, 1000, 1000, 100000).breakEven, null)
  assert.throws(() => activity(1, 1, 101, 0, 0, 1))
})
test('C · 手动反馈先对比再确认，保留已完成项，拒绝和过时方案不改计划', async () => {
  const o = await confirm((await input(phone))[0])
  const id = await send('draftPlan', { goal: { ...goal([o.id]), days: 3 } })
  const actions = read('job', id).plan!.actions
  actions[1].cost = 100
  actions[2].cost = 100
  await send('launch', { id, main: o.id, actions })
  await send('action', { id, index: 0, done: true, note: '已发新生群' })
  const original = read('job', id)
  const args = { id, feedback: '咨询 8 人，都问提前注销是否有违约金' }
  const first = await send('adjust', args)
  assert.match(first.reason, /最低在网期/)
  await send('adjust', args, 422)
  assert.deepEqual(read('job', id), original)
  await send('decide', { id: first.id, accept: false })
  assert.deepEqual(read('job', id), original)
  const stale = await send('adjust', args)
  await ledger({
    type: '推广支出',
    date: day(),
    demo: true,
    job: id,
    amount: 240,
    reason: '活动投入',
  })
  await send('decide', { id: stale.id, accept: true }, 422)
  await send('decide', { id: stale.id, accept: false })
  await ledger({
    type: '登记',
    date: day(),
    demo: true,
    count: 1,
    offer: o.id,
    job: id,
  })
  const prior = await book()
  const r = await send('adjust', args)
  assert.equal(r.remaining, 6000)
  assert.match(r.reason, /已报 1 单/)
  await send('decide', { id: r.id, accept: true })
  await send('decide', { id: r.id, accept: true }, 422)
  const next = read('job', id).plan!.actions
  assert.deepEqual(next[0], original.plan!.actions[0])
  assert.match(next[1].title, /核实.*注销/)
  assert.equal(plannedCents(next.slice(1)), 6000)
  assert.deepEqual(await book(), prior)
})

test('C · 联网只送必要单量和主动反馈，接口失败不改计划、不回填提案', async (t) => {
  const o = await confirm((await input(phone))[0])
  const id = await send('draftPlan', { goal: goal([o.id]) })
  await send('launch', {
    id,
    main: o.id,
    actions: read('job', id).plan!.actions,
  })
  const cfg = {
    LLM_BASE_URL: 'https://model.invalid/v1',
    LLM_API_KEY: 'local-test',
    LLM_MODEL: 'test-text',
  }
  Object.assign(process.env, cfg)
  t.after(() => {
    for (const k in cfg) delete process.env[k]
  })
  const requests: string[] = []
  t.mock.method(
    globalThis,
    'fetch',
    async (_url: unknown, init: RequestInit) => {
      requests.push(JSON.parse(String(init.body)).messages[1].content)
      return Response.json({ error: { code: 'Unavailable' } }, { status: 503 })
    },
  )
  const scope = { ...month(day(), true), offer: o.id, vendor: o.vendor }
  await ledger({ type: '登记', date: day(), count: 1, offer: o.id, job: id })
  const row = summarize(await book(), scope).orders[0]
  await ledger({ type: '核验', ids: [row.id], status: '有效' })
  const before = await snapshot()
  assert.equal(requests.length, 0)
  await send(
    'negotiate',
    { ...scope, target: 50, expected: 60, bonus: 1000, online: true },
    422,
  )
  await send('adjust', { id, feedback: '提前注销要付费吗', online: true }, 422)
  assert.equal(requests.length, 2)
  assert.match(requests[0], /有效单/)
  assert.match(requests[1], /提前注销/)
  for (const body of requests) {
    assert.doesNotMatch(body, /渠道甲|北京联通|330|430/)
    for (const value of [id, o.id, row.id]) assert.ok(!body.includes(value))
  }
  const after = await snapshot()
  assert.deepEqual(after.book, before.book)
  assert.deepEqual(after.jobs, before.jobs)
  assert.deepEqual(after.revisions, before.revisions)
})
