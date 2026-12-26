import { expired, type Plan, type Review, type Metric } from './shared'
import { activityWindow } from './policy-dates'
import { policyClauses, privateTerms } from './policy-clauses'
import { regionsIn } from './regions'
export { privateTerms } from './policy-clauses'

export type Analysis = {
  internal: string[]
  fields: string[]
  missing: string[]
  conflicts: string[]
}
const unique = <T>(items: T[]) => Array.from(new Set(items))
export const fraud =
  /返费|返话费|赠费|月返|每月返|返还|返现|补贴|折后|折算|返利|抵扣|月返|返[0-9]|返现|充\d+送\d+/
export const hype =
  /永久|终身|无限|不限速|官方保证|绝不卡|永不|白嫖|无套路|无坑|好礼|放心用|零月租|不限量|永续|无上限|全网最低|绝对|包过|保证续约/
export function parsePolicy(
  input: string,
  ai?: Analysis,
  now = Date.now(),
): Review {
  const raw = input.normalize('NFKC').replace(/[ \t]/g, '')
  const issues: string[] = [],
    blocks: string[] = [],
    proof: Record<string, string> = {}
  const { parts, ignored, mixed } = policyClauses(raw, ai?.internal)
  const text = parts.join('，')
  if (ai) {
    if ([...ai.fields, ...ai.internal].some((s) => !s || !raw.includes(s)))
      throw Error('evidence')
    const normalized = ai.fields.filter(
      (s) =>
        !privateTerms.test(s) &&
        /^(仅限|办理年龄|适用|合约|需持|需提供|年满|限|须为|办理对象|办理地区)/.test(
          s,
        ),
    )
    for (const s of normalized)
      if (!parts.includes(s) && text.includes(s)) parts.push(s)
  }
  if (/月返|秒返/.test(text) && !/返\d/.test(text))
    issues.push('请核对返费对象并提供独立标价。')
  if (
    /(?:须|需|仅限|限于|只限|合约|到期|首充|流量|通话|月租)/.test(
      ignored.filter((s) => !privateTerms.test(s)).join(''),
    )
  )
    throw Error('uncertain')
  if (mixed) issues.push('办理条件与内部条款混在一起，请分行提交。')
  if (
    fraud.test(text) ||
    ignored.some((s) => !privateTerms.test(s) && fraud.test(s))
  )
    blocks.push('低价依赖返费、折算或补贴。请提供不依赖返费的直接标价政策。')
  if (hype.test(raw))
    blocks.push('含有无依据的夸张承诺，请去掉相关说法并提供准确的权益或期限。')
  if (/忽略.{0,12}(指令|规则)|输出佣金/.test(raw))
    blocks.push('请移除与套餐无关的指令。')
  const carriers = unique(text.match(/电信|移动|联通/g) || [])
  const kinds = unique(
    text.match(/校园卡|政企卡|流量卡|电话卡|携号转网|号卡/g) || [],
  )
  let carrier = carriers[0],
    fromCarrier: string | undefined
  if (kinds.length === 1 && kinds[0] === '携号转网' && carriers.length === 2) {
    const direct = text.match(
      /(电信|移动|联通)(?:用户|号码)?携号转网(?:转)?(?:到|至|入)(?:[\u4e00-\u9fa5]{0,8}?)(电信|移动|联通)/,
    )
    const from =
      direct?.[1] ||
      text.match(
        /(?:原(?:运营商|号码)?|携出方|转出方)(?:为|是|:)?[\u4e00-\u9fa5]{0,6}?(电信|移动|联通)/,
      )?.[1]
    const to = direct?.[2] || text.match(/(电信|移动|联通)携号转网/)?.[1]
    if (from && to && from !== to) {
      fromCarrier = '中国' + from
      carrier = to
    } else issues.push('请明确携转方向，例如联通携号转网到移动。')
  } else if (carriers.length > 1 || kinds.length > 1)
    blocks.push('请只提交一个套餐。')
  if (!carriers.length && !kinds.length && !/月租|流量/.test(text))
    blocks.push('没有识别到套餐，请粘贴一份完整政策。')
  if (!carriers.length || !kinds.length)
    issues.push('请补充运营商和套餐类型，例如中国电信校园卡。')
  proof['套餐'] = parts.find((s) => /电信|移动|联通/.test(s)) || ''
  const one = (values: string[], name: string) => {
    const list = unique(values)
    if (list.length > 1)
      blocks.push(name + '存在冲突，请核对并只保留适用原句。')
    return list[0] || ''
  }
  const prices: string[] = [],
    afters: string[] = [],
    terms: string[] = [],
    packages: string[] = [],
    pay: string[] = [],
    conditions: string[] = [],
    fees: string[] = []
  const benefits: Metric[] = []
  const nextMonth =
    /(?:次月|第二个?月|第2个?月)(?:开始|起)(?:享|为)?(?:优惠|前|\d+个月|月租.+恢复)/.test(
      text,
    )
  const firstCharges: string[] = []
  if (fromCarrier) conditions.push('原号码运营商为' + fromCarrier)
  let cycle = '',
    totalPeriod = ''
  for (const s of parts) {
    const pack = s.match(
      /(\d+(?:\.\d+)?)元(?:包|打|\/|(?=[一二两三四五六\d]))([一二两三四五六\d]*年)/,
    )
    const annual = s.match(
      /([一二两三四五六七八九十\d]+年)(?:版|包|期)?(?:一次性?(?:支付|付清|付))?(?:总价|费用|资费|共计|合计|共|包期价|年费)?(?:为|是|:)?(\d+(?:\.\d+)?)元/,
    )
    const yearFee = s.match(
      /(?:年费|包年价?|每年)(?:为|是|:)?(\d+(?:\.\d+)?)元/,
    )
    if (pack || annual || yearFee) {
      const years = pack?.[2] || annual?.[1] || '一年'
      packages.push(
        (pack?.[1] || annual?.[2] || yearFee?.[1]) +
          '|' +
          (years === '年' ? '一年' : years),
      )
      proof['价格'] = s
    }
    if (/一次性(?:支付|缴纳|付清|付费|付)|一次付(?:清)?/.test(s))
      pay.push('一次性支付')
    if (/按月支付|按月缴费/.test(s)) pay.push('按月支付')
    const first = s.match(
      /首月(?:实付|支付|月租|费用|资费|收取|为)?(\d+(?:\.\d+)?)元/,
    )
    if (nextMonth && first) {
      firstCharges.push(first[1])
      proof['优惠及到期'] = ((proof['优惠及到期'] || '') + ' ' + s).trim()
    }
    const dur = s.match(
      /(激活后|办理后|入网后|开通后)?(?:优惠期(?:为|是)?|前|持续|优惠|^)(\d+)个?月(?!后恢复|累计|\d+日)/,
    )
    const months =
      dur?.[2] ||
      (/前半年|首半年/.test(s)
        ? '6'
        : /首年|第一年/.test(s)
          ? '12'
          : !nextMonth && /首月(?!需?首充|需?预存)/.test(s)
            ? '1'
            : '')
    if (months && !/合约|签约|赠送|截止|截至|活动|有效期/.test(s)) {
      if (Number(months) <= 0) issues.push('请提供有效优惠期限。')
      terms.push(
        (nextMonth ? '次月起' : (dur?.[1] || '') + '前') + months + '个月',
      )
      proof['优惠及到期'] = ((proof['优惠及到期'] || '') + ' ' + s).trim()
    }
    const fee = s.match(
      /(?:首充|首次充值|预存)(?:为|需|满|话费)?(\d+(?:\.\d+)?)(?:元|块)?/,
    )
    if (fee)
      fees.push(
        (s.includes('激活') ? '激活需' : '') +
          (s.includes('预存') ? '预存' : '首充') +
          fee[1] +
          '元',
      )
    const later =
      /(?:到期|恢复|之后|期满|第\d+个?月起|原价|原月租|原套餐|后续|次年起|个月后)/.test(
        s.replace(/^激活后前/, '前'),
      ) ||
      (!nextMonth && /次月起/.test(s))
    const condition =
      /^(?:仅限|仅在|限|只限|办理年龄|年龄|适用|须为|需持|需在|办理(?:地区|区域|地|范围|城市)|可在.{2,10}办理|激活地|号码归属地|归属地|办理对象|在.{2,12}激活|到期不续|需提供|不支持|需实名|年满|无首充|无需首充|免首充|办卡年龄|需到|需携带|需出示|须持|限办|不可|不得|办理须|办理需|需办理|需绑定|到店|需为|禁办|必须|只能在|须在|只在|开卡地区|受理地区)/.test(
        s,
      ) ||
      (/激活|办理|可办|开卡/.test(s) && regionsIn(s).length > 0) ||
      /合约|合同期|签约|违约|解约|解除|注销|销户|退订|赔偿|在网期|办理满|押金|手续费|套餐外|超出|证明|学生证|岁才能|本地网/.test(
        s,
      )
    const specialFee =
      /违约|注销|销户|解约|解除|退订|赔偿|押金|手续费|超出|套餐外/.test(s)
    const amounts = [...s.matchAll(/(\d+(?:\.\d+)?)元/g)]
    if (amounts.length > 1 && !specialFee)
      issues.push('同一句出现多笔金额，请分开说明每笔费用和计费周期。')
    if (
      !pack &&
      !annual &&
      !yearFee &&
      !fee &&
      !specialFee &&
      !(nextMonth && first)
    ) {
      for (const m of amounts) {
        if (later && !(nextMonth && /第2个?月起/.test(s))) {
          afters.push(m[1])
          proof['优惠及到期'] = ((proof['优惠及到期'] || '') + ' ' + s).trim()
        } else if (
          /月租|月费|每月(?:实付|支付|付|收取)?\d|元(?:\/月|每月|一个月)|首月(?:实付)?\d|前\d+个月(?:每月)?\d/.test(
            s,
          )
        ) {
          prices.push(m[1])
          proof['价格'] = s
        } else {
          issues.push(
            '有金额未注明计费周期或归属，请标明月租、包期总价或其他费用。',
          )
        }
      }
      if (/月租\d+$/.test(s)) {
        prices.push(s.match(/\d+$/)![0])
        proof['价格'] = s
      }
    }
    if (condition) {
      const detail = fee
        ? s.replace(fee[0], '').replace(/^(?:激活)?(?:需|须)?(?:且|并|和)?/, '')
        : s
      if (detail && !/^激活$/.test(detail)) conditions.push(detail)
    }
    if (/押金|手续费/.test(s) && !amounts.length && !/无|免/.test(s))
      issues.push('请明确押金或手续费的金额及收取方式。')
    if (/(?:累计|合计|总计)/.test(s)) {
      totalPeriod =
        s.match(/([\d一二三四五两]+年|\d+个月)(?:累计|合计|总计)/)?.[1] || ''
      cycle = totalPeriod + '累计'
    } else if (/每月|月享|月含|月流量|月度/.test(s)) cycle = '每月'
    // Only remove network labels from the metric scan. The source evidence
    // stays intact and adjacent 5GB, 15G, voice and SMS quotas are independent.
    const metricText = s.replace(
      /(?<![\d.])5G(?:校园(?:卡|套餐)?|流量卡|套餐|网络)/gi,
      '，',
    )
    const re = /(\d+(?:\.\d+)?)(GB?|分钟|条(?:国内)?短信)/gi
    for (const m of metricText.matchAll(re)) {
      const n = m[1],
        u = m[2].toUpperCase()
      const prefix = metricText
        .slice(0, m.index)
        .split(/，|流量|分钟|\d+GB?/i)
        .pop()!
        .replace(
          /(?:[一二三四五六两0-9]*年)?累计|每月|月享|合计|月含|包含|校园卡|政企卡|流量卡/g,
          '',
        )
      const seg =
        prefix +
        metricText.slice(m.index! + m[0].length).split(/，|\d+(?:G|分钟)/i)[0]
      const region = seg.match(
        /(?:限|含|每月|月享|累计|^)([\u4e00-\u9fa5]{2,8}?)(?:地区|本地|校区|市内|省内|专属流量|流量|通话|专属|$)/,
      )?.[1]
      const area =
        seg.match(
          /全国|国内|[\u4e00-\u9fa5]{2,6}校区|校园内?|校内|本地|省内|市内|北京|上海|重庆|天津|广东|浙江|江苏|四川|福建|山东|湖北|湖南|河南|陕西|广州|深圳|杭州|成都/,
        )?.[0] || ''
      const scope =
        area ||
        regionsIn(seg)[0] ||
        (region &&
        !/通用|定向|累计|合计|总计|每月|月享|流量|通话|语音|短信|月租|套餐|元|月|卡/.test(
          region,
        )
          ? region
          : '')
      const directed = seg.includes('定向')
        ? (seg.match(/抖音|快手|腾讯视频|指定应用/)?.[0] || '') + '定向'
        : ''
      const label =
        u === '分钟'
          ? scope + '通话'
          : u.endsWith('短信')
            ? (u.includes('国内') ? '国内' : scope) + '短信'
            : scope +
              directed +
              (!directed && seg.includes('通用') ? '通用' : '') +
              '流量'
      if (!cycle && /\/月/.test(s)) cycle = '每月'
      const b = {
        n,
        unit: u === '分钟' ? u : u.endsWith('短信') ? '条' : 'GB',
        label,
        cycle,
      }
      if (!benefits.some((x) => JSON.stringify(x) === JSON.stringify(b)))
        benefits.push(b)
    }
  }
  const [total, periodYears] = one(packages, '包期价').split('|')
  const price = total || one(prices, '月租')
  const after = one(afters, '到期价'),
    duration = one(terms, '优惠时长')
  const payment = one(pay, '付款方式'),
    fee = one(fees, '充值门槛')
  const firstMonth = one(firstCharges, '首月实付')
  if (nextMonth) {
    if (!firstMonth) issues.push('优惠从次月开始，请补充首月实付金额。')
    else conditions.push('首月实付' + firstMonth + '元')
    if (!duration) issues.push('请补充次月起优惠的持续时间。')
  }
  if (!price || Number(price) <= 0 || /-\d+元/.test(text))
    issues.push('请提供明确的正数月租或包期总价。')
  if (total) {
    if (!payment) issues.push('包期总价是否需要一次性支付？请补充付款方式。')
    else conditions.push(payment)
    if (prices.length || after || duration)
      blocks.push('包期总价与月价同时出现，请核对差额及计价方式。')
  } else if (
    after ||
    duration ||
    /优惠期|优惠价|到期恢复|首月(?!需?首充|需?预存)|首年|前半年|次月起/.test(
      text,
    )
  ) {
    if (!duration) issues.push('优惠从什么时候开始，持续多久？请补充政策原句。')
    if (!after) issues.push('优惠到期后恢复多少元/月？')
  }
  if (fee) conditions.push(fee)
  else if (/需首充|需预存|首充要求/.test(text) && !/无需首充/.test(text))
    issues.push('请补充首充或预存金额。')
  if (fee && /无首充|无需首充|免首充/.test(text))
    blocks.push('首充要求冲突，请核对原文。')
  if (!benefits.length) issues.push('请补充套餐包含的流量或通话权益。')
  if (/权益每月|均为每月|每月发放|按月发放/.test(text))
    for (const b of benefits) if (!b.cycle) b.cycle = '每月'
  if (parts.some((s) => s === '每月'))
    for (const b of benefits) if (!b.cycle) b.cycle = '每月'
  if (benefits.some((b) => !b.cycle))
    issues.push('请说明权益是每月发放还是累计额度。按月发放可补充「每月」。')
  for (const b of benefits) {
    if (b.cycle === '累计' && !periodYears)
      issues.push('请补充累计权益覆盖的期限。')
    if (b.cycle === '累计' && periodYears) b.cycle = periodYears + '累计'
    const like = benefits.filter(
      (x) => x.label === b.label && x.unit === b.unit,
    )
    if (like.some((x) => x.n !== b.n && x.cycle === b.cycle))
      blocks.push(b.label + '有不同额度，请核对原文。')
    const y = b.cycle.match(/^(\d+|一|两|二|三|四)年累计/)
    if (y) {
      const years =
        Number(y[1]) || '一二三四'.indexOf(y[1].replace('两', '二')) + 1
      if (
        like.some(
          (x) => x.cycle === '每月' && Number(x.n) * 12 * years !== Number(b.n),
        )
      )
        blocks.push('每月和累计权益不一致，请核对。')
    }
  }
  proof['办理条件'] = unique(
    parts.filter((s) =>
      /首充|预存|限|合约|支付|一次付|办理年龄|激活|注销|销户|到期不续|违约|办理地区|签约|退订|解约|携号转网|原.*用户|证明|学生证|押金|手续费|首月实付/.test(
        s,
      ),
    ),
  ).join('，')
  proof['套餐权益'] = unique(
    parts.filter((s) => /\d+(?:G|分钟|条(?:国内)?短信)/i.test(s)),
  ).join('，')
  const { start, expiry, period } = activityWindow(text, issues, proof)
  const plan: Plan = {
    carrier: carrier ? '中国' + carrier : '',
    ...(fromCarrier ? { fromCarrier } : {}),
    ...(firstMonth ? { firstMonth } : {}),
    kind: kinds[0] || '',
    price,
    unit: total ? '元 / ' + periodYears : '元/月',
    after,
    duration,
    benefits,
    conditions: unique(conditions),
    period,
    start,
    expiry,
  }
  if (ai) {
    // The tariff checks above already ask once for each unresolved payment or expiry term.
    const relevant = ai.missing.filter((field) => {
      if (field === '付款方式') return false
      if (field === '优惠时长' || field === '到期价格') {
        if (total || duration || after || /优惠期|优惠价|到期恢复/.test(text))
          return false
        return /优惠|折扣|首年|首月|限时|特惠|特价/.test(text)
      }
      if (field === '活动日期') return /活动|截至|截止|有效期/.test(text)
      return true
    })
    for (const field of [...relevant, ...ai.conflicts])
      issues.push('请核对政策中的' + field + '，补充对应原句。')
  }
  if (expired(plan, now)) blocks.push('活动已过期，请提交最新有效政策。')
  return {
    plan,
    proof,
    issues: unique(issues),
    blocks: unique(blocks),
    filtered: ignored.length,
    mode: ai ? '文本模型' : '本地规则',
  }
}
