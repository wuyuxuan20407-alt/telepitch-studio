import { addDay, offerName, type Job, type Offer } from './work'

export const states = ['待核验', '有效', '无效'] as const
export const problems = [
  '投诉',
  '提前注销',
  '在网不达标',
  '费用争议',
  '宣传不符',
  '其他异常',
] as const
export const flows = ['到账', '扣回', '赔付', '推广支出'] as const
export type Flow = (typeof flows)[number]
export type Order = {
  id: string
  date: string
  offer: string
  product: string
  revision: number
  vendor: string
  demo: boolean
  job?: string
  rate: number | null
  status: (typeof states)[number]
  settlement: '未结佣' | '已结佣' | '已扣回'
  issue: '正常' | '处理中' | '已关闭'
  problems: string[]
  updated: number
}
export type Entry = {
  id: string
  order?: string
  job?: string
  offer?: string
  vendor?: string
  demo: boolean
  date: string
  type: Flow
  cents: number
  reason: string
}
export type Book = { orders: Order[]; entries: Entry[] }
export type Scope = {
  demo: boolean
  from: string
  to: string
  vendor?: string
  offer?: string
  job?: string
}
export const yuan = (cents: number) =>
  '¥' + (cents / 100).toLocaleString('zh-CN', { maximumFractionDigits: 2 })
export const cents = (amount: number) => Math.round(amount * 100)
export const month = (today: string, demo = false): Scope => ({
  demo,
  from: today.slice(0, 8) + '01',
  to: today,
})
export const blank: Book = { orders: [], entries: [] }
// A job can span months and several offers. Entering from the execution
// page must include every row used by its feedback decisions.
export function taskScope(job: Job, book: Book, today: string): Scope {
  let from = job.goal.start < today ? job.goal.start : today
  for (const rows of [book.orders, book.entries]) {
    for (const row of rows) {
      if (row.job === job.id && row.demo === job.demo && row.date < from)
        from = row.date
    }
  }
  return { job: job.id, demo: job.demo, from, to: today }
}

export function taskOffers(job: Job, book: Book) {
  // Include evidence from jobs saved before binding history was recorded.
  // A candidate in goal.ids alone does not establish a past binding.
  const ids = new Set(job.offerHistory)
  if (job.plan) {
    ids.add(job.plan.main)
    for (const action of job.plan.actions)
      if (action.offer) ids.add(action.offer)
  }
  for (const rows of [book.orders, book.entries]) {
    for (const row of rows) {
      if (row.job === job.id && row.demo === job.demo && row.offer)
        ids.add(row.offer)
    }
  }
  return ids
}

type Product = Pick<Order, 'offer' | 'revision' | 'vendor' | 'product'>
export function bookProducts(
  book: Book,
  policies: Offer[],
  demo: boolean,
  job?: Job,
) {
  const rows = new Map<string, Product>()
  for (const o of book.orders) {
    if (o.demo === demo && (!job || o.job === job.id))
      rows.set(o.offer, {
        offer: o.offer,
        product: o.product,
        vendor: o.vendor,
        revision: o.revision,
      })
  }
  // An old version can have attributable expenses but no orders.
  const ids = job
    ? taskOffers(job, book)
    : new Set(book.entries.filter((e) => e.demo === demo).map((e) => e.offer))
  for (const p of policies) {
    if (p.demo === demo && ids.has(p.id) && !rows.has(p.id))
      rows.set(p.id, {
        offer: p.id,
        product: offerName(p),
        vendor: p.vendor,
        revision: p.revision,
      })
  }
  return rows
}

export function planningFacts(job: Job, book: Book) {
  const orders = book.orders.filter(
    (o) => o.job === job.id && o.demo === job.demo,
  )
  const spent = book.entries.reduce(
    (sum, e) =>
      e.job === job.id && e.demo === job.demo && e.type === '推广支出'
        ? sum + e.cents
        : sum,
    0,
  )
  // Each order's updated value increases on every edit. Summing these
  // monotonic values also detects offsetting changes with identical counts.
  const orderVersion = orders
    .reduce((v, o) => v + BigInt(o.updated), 0n)
    .toString()
  return {
    offer: job.plan?.main,
    budget: cents(job.goal.budget),
    spent,
    reported: orders.length,
    valid: orders.filter((o) => o.status === '有效').length,
    orderVersion,
  }
}

type PlanningFacts = ReturnType<typeof planningFacts>
export function sameFacts(
  previous: PlanningFacts | undefined,
  current: PlanningFacts,
) {
  // A legacy pending revision has no trustworthy order snapshot.
  return (
    !!previous &&
    previous.offer === current.offer &&
    previous.budget === current.budget &&
    previous.spent === current.spent &&
    previous.reported === current.reported &&
    previous.valid === current.valid &&
    previous.orderVersion === current.orderVersion
  )
}

export function summarize(book: Book, s: Scope) {
  const period = (d: string) => d >= s.from && d <= s.to
  const selected = (x: Order | Entry) =>
    x.demo === s.demo &&
    (!s.offer || x.offer === s.offer) &&
    (!s.vendor || x.vendor === s.vendor) &&
    (!s.job || x.job === s.job)
  const orders = book.orders.filter((o) => selected(o) && period(o.date))
  const entries = book.entries.filter((e) => selected(e) && period(e.date))
  const valid = orders.filter((o) => o.status === '有效')
  const due = valid.filter((o) => o.settlement === '未结佣')
  const sum = (t: Flow) =>
    entries.reduce((n, e) => n + (e.type === t ? e.cents : 0), 0)
  const received = sum('到账'),
    returned = sum('扣回'),
    paid = sum('赔付'),
    spent = sum('推广支出')
  const complaints = orders.filter((o) => o.problems.includes('投诉')).length
  return {
    orders,
    entries,
    count: orders.length,
    valid: valid.length,
    pending: orders.filter((o) => o.status === '待核验').length,
    invalid: orders.filter((o) => o.status === '无效').length,
    settled: orders.filter((o) => o.settlement === '已结佣').length,
    reversed: orders.filter((o) => o.settlement === '已扣回').length,
    open: orders.filter((o) => o.issue === '处理中').length,
    complaints,
    complaintRate: orders.length
      ? ((complaints * 100) / orders.length).toFixed(1) + '%'
      : '暂无数据',
    due: due.length,
    unknown: due.filter((o) => o.rate === null).length,
    estimate: due.reduce((n, o) => n + (o.rate ?? 0), 0),
    received,
    returned,
    paid,
    spent,
    net: received - returned - paid - spent,
    excluded:
      !!(s.offer || s.vendor) &&
      book.entries.some(
        (e) =>
          e.demo === s.demo &&
          period(e.date) &&
          !e.offer &&
          e.type === '推广支出',
      ),
  }
}
export function trend(book: Book, scope: Scope, days: number) {
  const from = addDay(scope.to, 1 - days)
  const { orders } = summarize(book, { ...scope, from })
  return Array.from({ length: days }, (_, i) => {
    const date = addDay(from, i),
      cohort = orders.filter((o) => o.date === date)
    return {
      date,
      count: cohort.length,
      valid: cohort.filter((o) => o.status === '有效').length,
    }
  })
}
export function tiers(n: number, target: number, rate: number, bonus: number) {
  if (
    ![n, target, rate, bonus].every((v) => Number.isSafeInteger(v) && v >= 0) ||
    !target ||
    !Number.isSafeInteger(n * (rate + bonus))
  )
    throw Error('请核对单量、门槛和金额。')
  const ordinary = n * rate
  return {
    ordinary,
    all: ordinary + (n >= target ? n * bonus : 0),
    extra: ordinary + Math.max(0, n - target) * bonus,
  }
}
export function activity(
  n: number,
  unit: number,
  percent: number,
  cost: number,
  fixed: number,
  original: number,
) {
  if (
    ![n, unit, percent, cost, fixed, original].every(
      (v) => Number.isSafeInteger(v) && v >= 0,
    ) ||
    percent > 100 ||
    !Number.isSafeInteger(
      n * (unit + cost) * 100 + fixed * 100 + original * 100,
    )
  )
    throw Error('请核对单量、金额和结算比例。')
  // Keep fractional cents through the multiplication, round only the final money.
  const contribution = unit * percent - cost * 100
  const threshold = (amount: number) =>
    contribution > 0 ? Math.ceil((amount * 100) / contribution) : null
  return {
    contribution: Math.round(contribution / 100),
    investment: n * cost + fixed,
    profit: Math.round((n * contribution) / 100) - fixed,
    breakEven: threshold(fixed),
    maintain: threshold(fixed + original),
  }
}
