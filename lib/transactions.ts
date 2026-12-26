import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { day } from './shared'
import { addDay, offerName } from './work'
import {
  states,
  problems,
  cents,
  taskOffers,
  type Order,
  type Entry,
} from './ledger'
import { read, insert, mutation, save, list, transact, valid } from './storage'

const amount = z.number().positive().max(10000000).multipleOf(0.01)
const date = z.iso.date().refine((d) => d <= day() && d >= '2000-01-01')
const linked = z.string().uuid()
const row = z.string().regex(/^TP[A-F0-9]{10}$/)
const targets = z
  .array(row)
  .min(1)
  .max(500)
  .refine((a) => new Set(a).size === a.length)
const change = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('登记'),
    offer: linked,
    date,
    job: linked.optional(),
    count: z.number().int().min(1).max(500),
  }),
  z.object({ type: z.literal('核验'), ids: targets, status: z.enum(states) }),
  z.object({
    type: z.literal('到账'),
    ids: targets,
    amount,
    date,
    reason: z.enum(['上游结佣', '补录到账']),
  }),
  z.object({
    type: z.literal('扣回'),
    id: row,
    date,
    amount,
    reason: z.enum(['提前注销', '在网不达标', '上游扣回', '投诉', '费用争议']),
  }),
  z.object({ type: z.literal('异常'), id: row, reason: z.enum(problems) }),
  z.object({ type: z.literal('关闭'), id: row }),
  z.object({
    type: z.literal('赔付'),
    id: row,
    date,
    amount,
    reason: z.enum(problems),
  }),
  z.object({
    type: z.literal('推广支出'),
    date,
    amount,
    job: linked.optional(),
    offer: linked.optional(),
    id: row.optional(),
    demo: z.boolean(),
    reason: z.enum(['地推物料', '渠道推广', '活动投入', '其他推广支出']),
  }),
  z.object({ type: z.literal('示例') }),
])
function newOrder(
  input: Pick<
    Order,
    | 'date'
    | 'demo'
    | 'vendor'
    | 'product'
    | 'offer'
    | 'revision'
    | 'rate'
    | 'job'
  >,
): Order {
  return {
    ...input,
    id: 'TP' + randomUUID().replaceAll('-', '').slice(0, 10).toUpperCase(),
    updated: Date.now(),
    status: '待核验',
    settlement: '未结佣',
    issue: '正常',
    problems: [],
  }
}
function cash(
  o: Order,
  type: Entry['type'],
  date: string,
  cents: number,
  reason: string,
) {
  if (date < o.date) throw Error('收支日期早于报单日。')
  insert('entry', {
    id: randomUUID(),
    demo: o.demo,
    order: o.id,
    offer: o.offer,
    vendor: o.vendor,
    job: o.job,
    date,
    type,
    cents,
    reason,
  })
}
const fixtureKey = 'sample-unicom-330'
// A separate demo cohort. No policy is automatically confirmed.
function fixture() {
  if (list('order').some((o) => o.offer === fixtureKey))
    throw Error('已载入过示例，请切换到示例范围查看。')
  const today = day()
  // Keep the entire example in the current Beijing month, even on day one.
  const daily = [3, 6, 4, 8, 5, 9, 7]
  const dates = daily.flatMap((n, i) =>
    Array<string>(n).fill(
      addDay(
        today,
        -Math.min(Number(today.slice(-2)) - 1, daily.length - i - 1),
      ),
    ),
  )
  for (const [i, d] of dates.entries()) {
    const o = newOrder({
      date: d,
      demo: true,
      vendor: '渠道甲',
      product: '北京联通校园卡 · 一年版',
      offer: fixtureKey,
      revision: 1,
      rate: 33000,
    })
    o.status = i < 36 ? '有效' : i < 40 ? '待核验' : '无效'
    if (i < 28) {
      o.settlement = '已结佣'
      cash(o, '到账', today, 33000, '上游结佣')
    }
    insert('order', o)
  }
}
function apply(c: z.infer<typeof change>) {
  if (c.type === '示例') return fixture()
  if (c.type === '登记') {
    const o = valid(c.offer)
    const p = o.review.plan
    if (p.start && day(p.start) > c.date) throw Error('报单日不在活动期内。')
    if (c.job) {
      const j = read('job', c.job)
      if (!j.active || j.plan?.main !== o.id || j.demo !== o.demo)
        throw Error('所选任务与政策不匹配。')
    }
    const rate =
      o.commission === ''
        ? null
        : cents(
            z
              .number()
              .min(0)
              .max(10000000)
              .multipleOf(0.01)
              .parse(Number(o.commission)),
          )
    for (let i = 0; i < c.count; i++)
      insert(
        'order',
        newOrder({
          offer: o.id,
          revision: o.revision,
          product: offerName(o),
          vendor: o.vendor,
          rate,
          job: c.job,
          demo: o.demo,
          date: c.date,
        }),
      )
    return
  }
  if (c.type === '推广支出') {
    if (c.id) {
      const o = read('order', c.id)
      if (o.demo !== c.demo || c.job || (c.offer && c.offer !== o.offer))
        throw Error('请核对支出归属。')
      cash(o, c.type, c.date, cents(c.amount), c.reason)
      return
    }
    const job = c.job ? read('job', c.job) : undefined
    if (job && (!job.active || !job.plan || job.demo !== c.demo))
      throw Error('请核对任务范围。')
    if (!job && c.offer) throw Error('请先选择支出关联的任务。')
    let offer = c.offer
    if (job) {
      const options = taskOffers(job, {
        orders: list('order'),
        entries: list('entry'),
      })
      if (!offer && options.size === 1) offer = job.plan!.main
      if (!offer || !options.has(offer))
        throw Error('请选择这笔推广支出实际所属的任务政策版本。')
    }
    // Retired versions remain valid for accounting only.
    const policy = offer ? read('offer', offer) : undefined
    if (policy && policy.demo !== c.demo) throw Error('请核对支出归属。')
    insert('entry', {
      id: randomUUID(),
      type: c.type,
      date: c.date,
      demo: c.demo,
      job: job?.id,
      offer,
      vendor: policy?.vendor,
      cents: cents(c.amount),
      reason: c.reason,
    })
    return
  }
  const orders = ('ids' in c ? c.ids : [c.id]).map((id) => read('order', id))
  if (
    orders.some((o) => o.demo !== orders[0].demo || o.offer !== orders[0].offer)
  )
    throw Error('请按同一上游与政策版本分批操作。')
  for (const o of orders) {
    switch (c.type) {
      case '核验':
        o.status = c.status
        break
      case '异常':
        o.issue = '处理中'
        if (!o.problems.includes(c.reason)) o.problems.push(c.reason)
        break
      case '关闭':
        if (o.issue !== '处理中') throw Error('没有待关闭异常。')
        o.issue = '已关闭'
        break
      case '到账':
        if (o.status !== '有效' || o.settlement !== '未结佣')
          throw Error('只有有效且未结佣的订单可到账。')
        cash(o, c.type, c.date, cents(c.amount), c.reason)
        o.settlement = '已结佣'
        break
      case '扣回': {
        const receipt = list('entry').find(
          (e) => e.order === o.id && e.type === '到账',
        )
        if (
          o.settlement !== '已结佣' ||
          !receipt ||
          receipt.cents !== cents(c.amount) ||
          receipt.date > c.date
        )
          throw Error('仅支持按实收整笔扣回一次，请核对到账日期和金额。')
        cash(o, c.type, c.date, receipt.cents, c.reason)
        o.settlement = '已扣回'
        break
      }
      case '赔付':
        if (o.issue === '正常') throw Error('请先登记异常。')
        cash(o, c.type, c.date, cents(c.amount), c.reason)
        break
    }
    o.updated = Math.max(o.updated + 1, Date.now())
    save('order', o)
  }
}
export function record(data: Record<string, unknown>) {
  const token = linked.parse(data.token),
    c = change.parse(data.change)
  return transact(() => {
    const prior = mutation(token),
      request = JSON.stringify(c)
    if (prior !== undefined) {
      if (prior !== request) throw Error('操作编号已使用，请重新核对。')
      return true
    }
    apply(c)
    insert('mutation', { id: token, request })
    return true
  })
}
