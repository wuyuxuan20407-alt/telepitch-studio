import { parsePolicy, type Analysis } from './policy'
import { agentFee, commissionLabel, policyClauses } from './policy-clauses'
import { policyRegions } from './regions'
export { area } from './regions'
import { analyze, config } from './services'
import type { Offer } from './work'
import { randomUUID } from 'node:crypto'

const business = /校园卡|政企卡|流量卡|电话卡|携号转网|号卡/
const ruleset = 'D2.2.1'
const price =
  /([一二两三四五六\d]+年)版(一次性?(?:支付|付清|付)|按月支付)?(\d+(?:\.\d+)?)元/g

export function splitOffers(text: string) {
  const raw = text.normalize('NFKC').replace(/[ \t]/g, '').replace(/\r/g, '')
  const parts = raw
    .split(
      /\n\s*\n|(?<=[。\n；;])(?=(?:渠道.{1,6}[,，])?(?:[\u4e00-\u9fff]{2,6})?(?:中国)?(?:联通|电信|移动)(?:校园卡|政企卡|流量卡|电话卡|携号转网|携转|号卡))/,
    )
    .map((s) => s.trim())
    .filter(Boolean)
  const result = parts.flatMap((item) => {
    const packs = Array.from(item.matchAll(price))
    if (packs.length < 2) return [item]
    const amounts = item.match(
      /(?:代理|佣金)[^。;\n]*?分别(?:拿|为|是|给)?((?:\d+(?:\.\d+)?元?[、,，]?)+)/,
    )
    const fees = amounts?.[1].match(/\d+(?:\.\d+)?/g) || []
    if (
      (amounts && fees.length !== packs.length) ||
      (!amounts && commissionLabel.test(item))
    )
      throw Error('佣金无法逐款匹配，请把每款资费与对应佣金分行录入。')
    if (
      packs.some(
        (p, i) =>
          i > 0 &&
          !/^[，,、和及或]+$/.test(
            item.slice(packs[i - 1].index! + packs[i - 1][0].length, p.index),
          ),
      )
    )
      throw Error('套餐条件不一定共用，请逐款分行录入。')
    return packs.map((p, i) => {
      const selected = (p[2] || '') + p[3] + '元包' + p[1]
      let body = item.replace(price, (_m, _a, _b, _c, index) =>
        index === p.index ? selected : '',
      )
      if (amounts)
        body = body.replace(amounts[0], '代理佣金' + fees[i] + '元，')
      return body
        .replace(/[,，、]{2,}/g, '，')
        .replace(/[,，、](?=。)|(?<=。)[,，、]/g, '')
        .replace(/两款每月均有/g, '每月')
    })
  })
  if (!result.length || result.length > 5)
    throw Error('一次请录入 1 至 5 款，更多政策请分批操作。')
  if (
    result.some(
      (s) =>
        Array.from(
          s.matchAll(/(?:元(?:\/|包)?[一二两三四五六\d]*年|年版一次付\d+元)/g),
        ).length > 1,
    )
  )
    throw Error('多款总价未分开，请每款写一行并注明运营商和适用条件。')
  return result
}
function sourceText(o: Offer) {
  const line = [o.excerpt, o.extra]
    .filter(Boolean)
    .join('\n')
    .normalize('NFKC')
    .replace(/[ \t]/g, '')
  // Only split known local syntax; keep source and the exact per-product evidence side by side.
  const canonical = line
    .replace(/携转/g, '携号转网')
    .replace(/携号转网套餐/g, '携号转网')
    .replace(
      price,
      (_, duration, pay, amount) => (pay || '') + amount + '元包' + duration,
    )
  return canonical
}
export async function checkOffer(o: Offer, cfg: ReturnType<typeof config>) {
  const canonical = sourceText(o)
  return reviewOffer(o, canonical, await analyze(cfg, canonical))
}

function reviewOffer(o: Offer, canonical: string, evidence?: Analysis): Offer {
  const review = parsePolicy(canonical, evidence)
  const { parts, ignored: terms } = policyClauses(canonical, evidence?.internal)
  const commission = agentFee(terms, review.issues)
  if (!business.test(canonical) && !review.issues.length)
    review.issues.push('请写明业务类型。')
  if (
    /待核实金额|(?:奖励|补助|激励|返款|赠款|返款对象不明)\d+元/.test(
      parts.join('，'),
    )
  )
    review.blocks.push(
      '请明确款项归属，区分客户支付、客户优惠和代理佣金后再解析。',
    )
  if (/待核实|看不清|无法辨认/.test(canonical))
    review.issues.push('有无法识别的内容，请修正转录文本后重新解析。')
  if (/视频会员|附赠|额外赠/.test(canonical))
    review.blocks.push('附加权益与条件需单独核实，当前不支持直接宣传此款。')
  if (
    review.plan.conditions.some((c) =>
      /渠道|代理|内结|上游|结算|佣|提成|扣回|奖励|有效单/.test(c),
    )
  )
    review.blocks.push('请把客户条件与内部条款分开。')
  const locations = policyRegions(review.plan.conditions, review.issues)
  return { ...o, ruleset, review, ...locations, commission, terms }
}

// Don't rewrite previously approved facts or re-send them to a provider.
// Only suspend legacy offers where local evidence no longer supports the record.
export function reviewedView(o: Offer): Offer {
  if (o.ruleset === ruleset || o.status === '已替代') return o
  try {
    const fresh = reviewOffer(o, sourceText(o))
    const a = o.review.plan,
      b = fresh.review.plan
    // Older records kept "在北京激活" and "限北京本地网号码" in the
    // confirmed conditions, without a separate field for matching. Reuse
    // only the locations that those same approved conditions already prove.
    const locations = policyRegions(a.conditions, [])
    const projected = {
      ...o,
      activation: o.activation ?? locations.activation,
      numberRegion: o.numberRegion ?? locations.numberRegion,
    }
    const same =
      (
        [
          'price',
          'unit',
          'after',
          'duration',
          'firstMonth',
          'carrier',
          'fromCarrier',
          'kind',
          'start',
          'expiry',
        ] as const
      ).every((k) => a[k] === b[k]) &&
      (['commission', 'region', 'activation', 'numberRegion'] as const).every(
        (k) => (projected[k] ?? '') === (fresh[k] ?? ''),
      ) &&
      b.conditions.every((c) => a.conditions.includes(c)) &&
      JSON.stringify(a.benefits) === JSON.stringify(b.benefits)
    if (
      same &&
      (o.review.blocks.length ||
        o.review.issues.length ||
        (!fresh.review.blocks.length && !fresh.review.issues.length))
    )
      return projected
  } catch {
    // Unclear or mixed source. Preserve it for manual review.
  }
  return {
    ...o,
    status: '需复核',
    review: {
      ...o.review,
      blocks: [
        '旧版核对结果与现有规则不符，已暂停取用。请点「更新政策」对照原文重新核对。',
      ],
    },
  }
}
export async function intake(
  input: { raw: string; source: string; vendor: string; demo: boolean },
  cfg: ReturnType<typeof config>,
  previous?: Offer,
) {
  const parts = splitOffers(input.raw)
  if (previous && parts.length !== 1)
    throw Error('更新时只提交当前这一款的最新政策。')
  const offers: Offer[] = []
  for (const excerpt of parts) {
    const blank: Offer = {
      ...input,
      id: randomUUID(),
      at: Date.now(),
      status: '待核对',
      revision: (previous?.revision ?? 0) + 1,
      previous: previous?.id,
      checks: [],
      review: parsePolicy(''),
      terms: [],
      region: '',
      commission: '',
      excerpt,
      extra: '',
    }
    offers.push(await checkOffer(blank, cfg))
  }
  return offers
}
