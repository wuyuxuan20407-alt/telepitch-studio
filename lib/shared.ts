export const reminder =
  '发布前请核对最新政策。政策有变，请重新生成并使用新版。已下载到本地的旧图片不会自动更新。'
export const samples = [
  '中国电信校园卡，仅限在校学生。每月 155G 通用流量、30G 定向流量、100 分钟国内通话。激活需首充 100 元。优惠期月租 29 元，到期恢复 39 元/月。办理活动 2026-09-01 至 2027-08-31。渠道佣金 120 元，次月在网结算。',
  '中国联通流量卡，每月 80G 通用流量，原月租 39 元，店铺每月返 20 元，折算后只要 19 元/月，永久不限速！代理佣金 90 元。',
]
export function day(time = Date.now()) {
  return new Date(time + 28800000).toISOString().slice(0, 10)
}
export type Metric = { n: string; unit: string; label: string; cycle: string }
export type Plan = {
  carrier: string
  fromCarrier?: string
  firstMonth?: string
  kind: string
  price: string
  unit: string
  after: string
  duration: string
  benefits: Metric[]
  conditions: string[]
  period: string
  expiry: number | null
  start: number | null
}
export type Review = {
  plan: Plan
  issues: string[]
  blocks: string[]
  filtered: number
  mode: string
  proof: Record<string, string>
  ticket?: string
}
export type Creative = {
  design?: { layout: import('./studio').Layout; accent: string }
  demo?: boolean
  theme?: import('./themes').Theme
  title: string
  sub: string
  copy: string
  date: string
  bg: string
  version: string
}
export const priceText = (p: Plan) =>
  p.duration
    ? (p.firstMonth ? '首月实付' + p.firstMonth + '元，' : '') +
      p.duration +
      ' ' +
      p.price +
      ' 元/月，之后 ' +
      p.after +
      ' 元/月'
    : p.price + ' ' + p.unit
export const metrics = (p: Plan) =>
  p.benefits
    .map(
      (b, i) =>
        (i === 0 || p.benefits[i - 1].cycle !== b.cycle ? b.cycle + ' ' : '') +
        b.n +
        b.unit +
        ' ' +
        b.label,
    )
    .join('、')
export function publicConditions(p: Plan): string[] {
  const conditions = new Set(p.conditions)
  if (p.fromCarrier) conditions.add('原号码运营商为' + p.fromCarrier)
  if (p.firstMonth) conditions.add('首月实付' + p.firstMonth + '元')
  return [...conditions]
}
export function rows(p: Plan) {
  return {
    套餐: p.carrier + p.kind,
    价格: p.price ? p.price + ' ' + p.unit : '待核对',
    优惠及到期:
      p.after || p.duration
        ? p.duration && p.after
          ? p.duration + '，之后 ' + p.after + ' 元/月'
          : '待补充'
        : '不适用',
    套餐权益: metrics(p) || '待补充',
    办理条件: publicConditions(p).join('，') || '未提供',
    活动有效期: p.period || '未提供',
  }
}
export function expired(p: Plan, now = Date.now()) {
  return p.expiry !== null && now >= p.expiry
}
