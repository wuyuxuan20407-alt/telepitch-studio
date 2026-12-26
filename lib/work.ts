import {
  day,
  expired,
  metrics,
  priceText,
  publicConditions,
  type Creative,
  type Plan,
  type Review,
} from './shared'
import { matchesRegion, regionsIn } from './regions'
export const audiences = ['校园客群', '社会客群'] as const
export const channels = [
  '新生群',
  '微信群',
  '校园墙',
  '朋友圈',
  '线下地推',
  '小红书',
  '抖音',
]
export const formats = ['微信群', '朋友圈', '小红书', '抖音口播']
export const sources = ['粘贴文字', '电话转述', '政策截图']
export const kinds = ['校园卡新开', '流量卡新开', '携号转网', '政企卡新开']
export const phone =
  '渠道甲，北京联通校园卡新开，仅限在京高校在校生，在北京激活。一年版一次付 500 元，两年版一次付 800 元。两款每月均有 60GB 全国通用流量、200 分钟国内通话。到期不续费即停止服务。代理每个有效单分别拿 330 元、430 元，激活满 30 天且在网为有效单。'
export const port =
  '中国移动携号转网，办理地区北京，限北京本地网号码。月租49元，每月40GB全国通用流量、300分钟国内通话。'
export type Offer = {
  id: string
  revision: number
  previous?: string
  status: '待核对' | '已确认' | '已替代' | '需复核'
  ruleset?: 'D2' | 'D2.2.1'
  at: number
  confirmed?: number
  source: string
  vendor: string
  raw: string
  excerpt: string
  extra: string
  review: Review
  commission: string
  terms: string[]
  region: string
  activation?: string
  numberRegion?: string
  demo: boolean
  checks: number[]
}
export type Goal = {
  name: string
  kind: string
  city: string
  applyCity?: string
  activationCity?: string
  numberRegion?: string
  group: number
  channels: string[]
  start: string
  days: number
  target: number
  budget: number
  ids: string[]
  focus: string
}
export type Action = {
  offer?: string
  cost?: number
  date: string
  channel: string
  title: string
  asset: '素材' | '答疑' | '须知'
  done: boolean
  note: string
}
export function plannedCents(actions: { cost?: number }[]) {
  return actions.reduce((sum, a) => sum + Math.round((a.cost ?? 0) * 100), 0)
}
export type Proposal = {
  main: string
  why: string
  concern: string
  approach: string[]
  actions: Action[]
  mode: string
}
export type Job = {
  id: string
  offerHistory?: string[]
  at: number
  goal: Goal
  plan?: Proposal
  active: boolean
  demo: boolean
}
export type Selection = Record<'text' | 'vision' | 'image', string>
export type ModelOptions = { selected: Selection } & Record<
  keyof Selection,
  { id: string; label: string }[]
>
export type Space = {
  shelf?: import('./studio').Shelf
  book?: import('./ledger').Book
  revisions?: import('./changes').Revision[]
  models?: ModelOptions
  offers: Offer[]
  jobs: Job[]
  mode: string
  vision: string
  now: number
}
export type Material = Creative & {
  copies: string[]
  textModel?: string
  imageModel?: string
}
export type Answer = { answer: string; evidence: string[]; known: boolean }
export const isPort = (p: Plan) => p.kind === '携号转网'
export const kindOf = (p: Plan) =>
  isPort(p)
    ? kinds[2]
    : p.kind === '校园卡'
      ? kinds[0]
      : p.kind === '政企卡'
        ? kinds[3]
        : kinds[1]
export function offerName(o: Offer) {
  const p = o.review.plan
  return (
    (p.carrier + p.kind || '待核对套餐') +
    (p.unit.includes('年')
      ? ' · ' + p.unit.split('/')[1].trim() + '版'
      : p.price
        ? ' · ' + p.price + '元档'
        : '')
  )
}
export const stateOf = (o: Offer, now: number) =>
  o.status === '已替代'
    ? o.status
    : expired(o.review.plan, now)
      ? '已过期'
      : o.status

// Existing workspaces may contain siblings created before updates were serialized.
// Resolve each lineage consistently, without touching order or confirmation history.
export function policyHeads(offers: Offer[]) {
  const byId = new Map(offers.map((o) => [o.id, o]))
  const roots = new Map<string, string>()
  const latest = new Map<string, Offer>()
  for (const item of offers) {
    let ancestor = item
    while (
      ancestor.previous &&
      byId.has(ancestor.previous) &&
      !roots.has(ancestor.id)
    )
      ancestor = byId.get(ancestor.previous)!
    const root = roots.get(ancestor.id) ?? ancestor.id
    roots.set(item.id, root)
    const prev = latest.get(root)
    if (
      !prev ||
      item.revision > prev.revision ||
      (item.revision === prev.revision && item.at > prev.at)
    )
      latest.set(root, item)
  }
  return new Map(offers.map((o) => [o.id, latest.get(roots.get(o.id)!)!]))
}

export const channelGuide: Record<string, string> = {
  微信群: '按群规分享套餐适用条件与费用，收集需要单独核实的问题。',
  新生群: '先问大家最关心的开卡费用，再发政策图，收集未回答的问题。',
  校园墙: '围绕资费和注销条件整理答疑，按投稿规则提交。',
  朋友圈: '发布套餐适用条件和费用，邀请有意向的朋友主动咨询。',
  线下地推: '先核实场地许可，再面对面讲解资费和退出条件。',
  小红书: '发一篇选卡经验笔记，把适用地区和付款门槛放在前面。',
  抖音: '录制一段口播，对照政策逐条讲清费用和常见误解。',
}

export function replacementAdvice(next: Offer, goal: Goal) {
  return {
    main: next.id,
    why: reason(next),
    approach: goal.channels.map((c) => channelGuide[c]),
    concern: isPort(next.review.plan)
      ? '请重新核实原号码、合约及关联业务费用。'
      : '请按新版核对适用条件、首次支付和到期规则。',
    mode: '已按所选政策重排',
  }
}

// Never copy an old selling point (including an agent-edited tariff) across
// policies. Completed work keeps its own price, notes and historical link.
export function replacementActions(
  plan: Proposal,
  next: Offer,
  remainingCents: number,
) {
  const titles = {
    素材: '按新版政策制作推广素材',
    答疑: '核实新版资费及适用条件并答疑',
    须知: '按新版政策讲解办理须知',
  }
  let available = Math.max(0, remainingCents)
  return plan.actions.map((a) => {
    if (a.done) return { ...a, offer: a.offer ?? plan.main }
    const cost = Math.min(available, Math.round((a.cost ?? 0) * 100))
    available -= cost
    return {
      ...a,
      offer: next.id,
      title: titles[a.asset],
      note: '',
      cost: cost / 100,
    }
  })
}
export function addDay(date: string, n: number) {
  return day(Date.parse(date + 'T00:00:00+08:00') + n * 86400000)
}
export const dateLabel = (date: string) => date.slice(5).replace('-', '/')
// A replacement must cover the remaining dates. Completed actions retain their
// own version and never push the required start date into the past.
export function remainingGoal(j: Job): Goal {
  const first =
    j.active && j.plan ? j.plan.actions.findIndex((a) => !a.done) : 0
  if (first <= 0) return j.goal
  return {
    ...j.goal,
    start: addDay(j.goal.start, first),
    days: j.goal.days - first,
  }
}
export function fit(o: Offer, g: Goal, now: number) {
  const p = o.review.plan
  if (stateOf(o, now) !== '已确认') return stateOf(o, now)
  if (kindOf(p) !== g.kind) return '业务类型不同'
  const location = g.city.trim()
  if (!matchesRegion(o.region, g.applyCity?.trim() || location))
    return '请核实办理地，需在' + o.region + '办理'
  if (!matchesRegion(o.activation, g.activationCity?.trim() || location))
    return '请核实激活地，需在' + o.activation + '激活'
  if (!matchesRegion(o.numberRegion, g.numberRegion?.trim() || ''))
    return '请核实原号码归属地，限' + o.numberRegion + '号码'
  if (g.start && Number.isFinite(Date.parse(g.start))) {
    if (p.start && day(p.start) > g.start) return '活动尚未开始'
    if (p.expiry && day(p.expiry - 1) < addDay(g.start, g.days - 1))
      return '活动无法覆盖所选日期'
  }
  return ''
}
export function ordered(offers: Offer[]) {
  return [...offers].sort((a, b) => {
    const x = a.review.plan,
      y = b.review.plan
    return x.unit.includes('年') === y.unit.includes('年')
      ? Number(x.price) - Number(y.price)
      : 0
  })
}
export function reason(o: Offer, alt?: Offer) {
  const p = o.review.plan,
    b = alt?.review.plan
  const diff = b ? Number(b.price) - Number(p.price) : 0
  if (
    b &&
    kindOf(b) === kindOf(p) &&
    diff > 0 &&
    [b, p].every(
      (x) => x.unit.includes('年') && x.conditions.includes('一次性支付'),
    )
  )
    return (
      '首次比' +
      b.unit.split('/')[1].trim() +
      '版少付 ' +
      Number(diff.toFixed(2)) +
      ' 元，适合优先控制首次支出的客户。'
    )
  return (
    priceText(p) +
    '，' +
    metrics(p) +
    '。' +
    (isPort(p)
      ? '先核对归属地、原合约和解约成本。'
      : '先核对办理对象和付款条件，再推荐。')
  )
}
export const groupName = (group: number) => audiences[group]
export const formatOf = (channel: string) =>
  channel === '抖音'
    ? 3
    : channel === '小红书'
      ? 2
      : channel === '朋友圈' || channel === '校园墙'
        ? 1
        : 0
export function outlines(p: Plan) {
  const conditions = publicConditions(p).filter(
    (c) => !p.firstMonth || c !== '首月实付' + p.firstMonth + '元',
  )
  const contract = /合约|合同期|签约|违约|销户|注销|退订|解除|解约|赔偿|在网期/
  const fees = /支付|首充|预存|续费|到期|押金|手续费|超出|套餐外/
  const other = conditions.filter((c) => !contract.test(c))
  return [
    [
      '资费与扣款',
      priceText(p) +
        '。' +
        (other.filter((c) => fees.test(c)).join('，') ||
          '请核实首次扣款、续费和首充要求。'),
    ],
    [
      '权益与限制',
      metrics(p) +
        '。' +
        (other.filter((c) => !fees.test(c)).join('，') ||
          '核实适用人群和地区。'),
    ],
    [
      '合约与注销',
      conditions.filter((c) => contract.test(c)).join('，') ||
        '请核实合约期、提前注销费用和余额处理。',
    ],
    ['网络体验', '请核实常用地点覆盖和终端条件，实际网速受环境影响。'],
    isPort(p)
      ? [
          '携出资格与原权益',
          '请核实原号码归属地、携出资格、宽带、副卡、积分及原优惠如何处理。',
        ]
      : [
          '二次号码提醒',
          '新办理的手机号码可能为运营商回收后重新投放的号码，存在历史账号绑定、误拨或骚扰来电的可能。如遇相关问题，可联系运营商咨询号码焕新及历史绑定解除服务。',
        ],
  ]
}
export function compareCost(p: Plan, old: string, fee: string) {
  if (
    !old.trim() ||
    !fee.trim() ||
    !isPort(p) ||
    p.unit !== '元/月' ||
    ![old, fee].every((x) => /^\d{1,6}(\.\d{1,2})?$/.test(x))
  )
    return null
  const months = p.duration ? Number(p.duration.match(/\d+/)?.[0]) : 12
  const delayed = /次月|第二个月|第2个月/.test(p.duration)
  if (
    !Number.isInteger(months) ||
    months < 1 ||
    !!p.after !== !!p.duration ||
    delayed !== !!p.firstMonth ||
    [p.price, p.after || '0', p.firstMonth ?? '0'].some(
      (x) => !/^\d{1,6}(\.\d{1,2})?$/.test(x),
    )
  )
    return null
  const cents = (x: string) => Math.round(Number(x) * 100)
  const window = delayed ? 11 : 12
  const base = cents(old) * 12,
    next =
      cents(p.firstMonth || '0') +
      cents(p.price) * Math.min(window, months) +
      cents(p.after) * Math.max(0, window - months)
  return {
    old: base / 100,
    next: next / 100,
    sum: (next + cents(fee)) / 100,
    diff: (next + cents(fee) - base) / 100,
  }
}

export function assessSwitch(
  o: Offer,
  old: string,
  fee: string,
  facts: {
    region: string
    carrier: string
    contract: string
    linked: string
    confirmed: boolean
  },
) {
  const p = o.review.plan
  const missing = (s: string) =>
    !s.trim() ||
    /不清楚|不确定|待定|未知|待核|待查|不详|没确认|未确认|不知道|待确认|未核实|[？?]/.test(
      s,
    )
  const issues: string[] = []
  if (
    missing(facts.region) ||
    regionsIn(facts.region).length !== 1 ||
    !matchesRegion(o.numberRegion, facts.region)
  )
    issues.push(
      o.numberRegion
        ? '原号码须属于' + o.numberRegion + '本地网'
        : '请核实原号码归属地',
    )
  if (!/^中国(?:联通|电信|移动|广电)$/.test(facts.carrier))
    issues.push('请核实原运营商')
  else if (p.fromCarrier && facts.carrier !== p.fromCarrier)
    issues.push('原运营商须为' + p.fromCarrier)
  if (facts.carrier && facts.carrier === p.carrier)
    issues.push('原运营商与转入方相同，请核对携转方向')
  if (missing(facts.contract)) issues.push('请核实原合约、到期日与解约费')
  if (missing(facts.linked)) issues.push('请核实宽带、副卡及相关费用')
  const cost = compareCost(p, old, fee)
  if (!cost)
    issues.push('请核对原月实付、首月及后续资费和新增费用，无新增费用时填 0')
  if (!facts.confirmed)
    issues.push('请确认原月实付全年不变，并核实全部新增费用')
  return { cost: issues.length ? null : cost, issues }
}

// These examples only populate the source field. Every policy goes through intake and confirmation.
export const showcasePolicies = [
  [
    '联通校园卡',
    '中国联通校园卡，仅限在校学生。每月155GB通用流量、30GB定向流量、100分钟国内通话。激活需首充100元。激活后前12个月月租29元，到期恢复39元/月。',
  ],
  [
    '电信政企卡',
    '中国电信政企卡，限合作单位员工，需提供在职证明。每月60GB通用流量、800分钟国内通话、100条国内短信。激活后前24个月月租69元，到期恢复89元/月。',
  ],
  [
    '移动流量卡',
    '中国移动流量卡，限年满18周岁。每月100GB通用流量、30GB定向流量、200分钟国内通话。激活需首充50元。激活后前12个月月租39元，到期恢复59元/月。',
  ],
].map(([name, raw]) => ({
  name,
  raw: raw + '办理活动 2026-09-01 至 2027-08-31。',
}))
