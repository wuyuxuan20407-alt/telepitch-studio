import { day, priceText, metrics, publicConditions } from './shared'
import {
  addDay,
  fit,
  kindOf,
  offerName,
  ordered,
  reason,
  stateOf,
  type Goal,
  type Offer,
} from './work'
import { matchesRegion } from './regions'

export const label = (o: Offer) => offerName(o) + ' · V' + o.revision
export const summary = (o: Offer) => {
  const p = o.review.plan
  return [label(o), priceText(p), metrics(p), ...publicConditions(p), p.period]
    .filter(Boolean)
    .join('，')
}

// Browsing can list restrictions even before the agent knows the prospect's
// location. A plan, on the other hand, must pass the full eligibility check.
function exclusion(o: Offer, g: Partial<Goal>, planning: boolean, now: number) {
  if (stateOf(o, now) !== '已确认') return stateOf(o, now)
  if (g.kind && kindOf(o.review.plan) !== g.kind) return '业务类型不同'
  if (planning) return fit(o, g as Goal, now)
  const p = o.review.plan
  const { city, applyCity = city, activationCity = city, numberRegion } = g
  if (applyCity && !matchesRegion(o.region, applyCity))
    return '办理地需为' + o.region
  if (activationCity && !matchesRegion(o.activation, activationCity))
    return '激活地需为' + o.activation
  if (numberRegion && !matchesRegion(o.numberRegion, numberRegion))
    return '原号码需归属' + o.numberRegion
  const start = g.start || day(now)
  if (p.start && day(p.start) > start) return '活动尚未开始'
  if (p.expiry && day(p.expiry - 1) < addDay(start, (g.days || 1) - 1))
    return '活动无法覆盖所选日期'
  return ''
}
export function selectPolicies(
  pool: Offer[],
  g: Partial<Goal>,
  planning: boolean,
  carrier?: string,
) {
  const now = Date.now()
  const selected: Offer[] = [],
    excluded: string[] = []
  for (const o of pool) {
    const fail =
      carrier && !o.review.plan.carrier.includes(carrier)
        ? '运营商不同'
        : exclusion(o, g, planning, now)
    if (fail) excluded.push(label(o) + ' · ' + fail)
    else selected.push(o)
  }
  const matches = ordered(selected)
  const detail = [
    '检查 ' + pool.length + ' 款，匹配 ' + matches.length + ' 款。',
    ...excluded.slice(0, 5),
  ].join('\n')
  return { matches, detail, excluded }
}
export function comparison(offers: Offer[]) {
  const [main, alt] = offers
  const advice =
    alt &&
    kindOf(main.review.plan) === kindOf(alt.review.plan) &&
    main.review.plan.unit.includes('年') &&
    alt.review.plan.unit.includes('年') &&
    main.review.plan.price !== alt.review.plan.price
      ? reason(main, alt)
      : ''
  return [
    ...offers.slice(0, 5).map(summary),
    advice,
    offers.length === 1 ? '只有这一款符合条件，没有可比较的备选。' : '',
    offers.length > 5 ? '仅展示前五款，请在政策库勾选要比较的产品。' : '',
  ]
    .filter(Boolean)
    .join('\n')
}
