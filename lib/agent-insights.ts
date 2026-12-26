import type { AssistantContext } from './assistant'
import type { Conversation } from './agent-session'
import {
  activity,
  cents,
  month,
  summarize,
  taskScope,
  tiers,
  yuan,
} from './ledger'
import { area, regionsIn } from './regions'
import { day } from './shared'
import { list } from './storage'
import { assessSwitch, offerName, type Job, type Offer } from './work'

export function sales(c: AssistantContext, j?: Job) {
  const book = { orders: list('order'), entries: list('entry') }
  const s =
    c.scope ??
    (j
      ? taskScope(j, book, day())
      : {
          ...month(day(), !!c.demo),
          offer: c.ids?.length === 1 ? c.ids[0] : undefined,
        })
  if (!s.job && !c.scope && (c.ids?.length ?? 0) > 1)
    return '请在销量与佣金页选定一款产品，或清空多选后查看全部。'
  const r = summarize(book, s)
  return [
    (s.demo ? '示例账本' : '正式账本') +
      ' · ' +
      s.from +
      ' 至 ' +
      s.to +
      (s.job ? ' · 指定任务' : '') +
      (s.vendor ? ' · 指定上游' : '') +
      (s.offer ? ' · 指定产品' : ''),
    '报单 ' +
      r.count +
      '，有效 ' +
      r.valid +
      '，待核验 ' +
      r.pending +
      '，无效 ' +
      r.invalid +
      '，异常处理中 ' +
      r.open +
      '。',
    '已结佣 ' +
      r.settled +
      ' 单，待结 ' +
      r.due +
      ' 单。已知待结估算 ' +
      yuan(r.estimate) +
      (r.unknown ? '，另有 ' + r.unknown + ' 单佣金未知' : '') +
      '。',
    '到账 ' +
      yuan(r.received) +
      '，扣回 ' +
      yuan(r.returned) +
      '，赔付 ' +
      yuan(r.paid) +
      '，推广支出 ' +
      yuan(r.spent) +
      '，现金净额 ' +
      yuan(r.net) +
      '。',
    r.excluded ? '已排除未归属到产品或上游的支出。' : '',
  ]
    .filter(Boolean)
    .join('\n')
}

export function progress(j?: Job, index?: number) {
  if (!j?.plan) return '请先打开要查看的营销任务。'
  const a = j.plan.actions
  const current = index === undefined ? a.find((item) => !item.done) : a[index]
  return [
    j.goal.name +
      ' · ' +
      (j.active ? '执行中' : '手动草稿') +
      ' · 完成 ' +
      a.filter((x) => x.done).length +
      '/' +
      a.length +
      ' 项。目标 ' +
      j.goal.target +
      ' 个有效单。',
    current
      ? current.date +
        ' · ' +
        current.channel +
        ' · ' +
        current.title +
        (current.done ? '（已完成）' : '')
      : '逐日动作已全部完成。',
    '渠道为' + j.goal.channels.join('、') + '。完成动作不会自动登记销量。',
  ].join('\n')
}

// Only labeled numbers supplied by the user enter a calculation. Tool
// arguments cannot inject a price, a commission or a presumed contract.
export function calculate(
  tool: string,
  message: string,
  state: Conversation,
  offers: Offer[],
): string {
  const ports = offers.filter((o) => o.review.plan.kind === '携号转网')
  const f =
    state.facts?.tool === tool &&
    (!state.facts.offer || state.facts.offer === ports[0]?.id)
      ? state.facts
      : ({ tool } as Record<string, string>)
  state.facts = f
  const q = message.normalize('NFKC').replace(/\s/g, '')
  // Keep an explicit 'unknown' separate from both zero and an omitted update.
  function amount(key: string, re: RegExp) {
    const matches = [
      ...q.matchAll(
        new RegExp(
          '(?:' +
            re.source +
            ')(?:为|是|:|每单|每张|改为|改成|约|共|合计|¥)*' +
            '(未知|不清楚|不确定|未核实|待核实|不知道|不详|[0-9]{1,8}(?:\\.[0-9]{1,2})?)(?![0-9.万千])',
          'g',
        ),
      ),
    ]
    if (!matches.length) return false
    const values = new Set(matches.map((m) => m[1]))
    f[key] = values.size === 1 && /^\d/.test(matches[0][1]) ? matches[0][1] : ''
    return true
  }
  if (tool === 'comparePortingCost') {
    if (ports.length !== 1) return '请先在售前助手选择一款适用的携转政策。'
    const offer = ports[0]
    f.offer = offer.id

    if (
      amount(
        'old',
        /原月实付|原月租|当前月租|现在每月|原套餐(?:每月实付|实付|每月|月租)/,
      )
    )
      delete f.stable
    // A stated all-in total already includes the penalty. With itemized fees,
    // keep the penalty and other costs distinct across follow-up questions.
    const penalty = amount('penalty', /解约费(?:用)?|违约金/)
    const linked = amount('linkedCost', /关联业务(?:变更)?费(?:用)?/)
    const extra = amount(
      'extra',
      /(?<!全部|所有|总)新增费(?:用)?|其他费用|额外费用/,
    )
    const total = amount(
      'total',
      /(?:全部|所有|总)新增费用|新增费用(?:总计|总额)/,
    )
    const noPenalty = /(?:没有|无|免)(?:解约费|违约金)(?=$|[,。;、])/.test(q)
    const noExtra = /(?:没有|无)(?:其他|新增|额外)费用(?=$|[,。;、])/.test(q)
    if (noPenalty)
      f.penalty = penalty && (!f.penalty || +f.penalty !== 0) ? '' : '0'
    if (noExtra) f.extra = extra && (!f.extra || +f.extra !== 0) ? '' : '0'
    if (penalty || linked || extra || noPenalty || noExtra) {
      if (!total) delete f.total
      delete f.verified
    }
    if (total) delete f.verified

    const region = q.match(
      /(?:归属地|原号码属|本地网)(?:是|为|:|在)?([^,。;]{2,10})/,
    )?.[1]
    if (region) f.region = regionsIn(region).join('、')
    const carrier = q.match(
      new RegExp(
        '(?:原运营商|原来是|从|原号码|原卡)(?:是|为|:)?(?:' +
          area.source +
          ')?(?:中国)?(移动|电信|联通|广电)',
      ),
    )?.[1]
    if (carrier) f.carrier = '中国' + carrier
    if (/(?:无|没有|已核实|已到期的?)合约|合约(?:已到期|已核实|已结束)/.test(q))
      f.contract = '已核实'
    if (/(?:无|没有|已核实)关联业务|关联业务已核实/.test(q)) f.linked = '已核实'
    if (/确认原月实付全年不变/.test(q)) f.stable = '是'
    if (/已核实全部新增费用|全部新增费用已核实/.test(q)) f.verified = '是'
    for (const part of q.split(/[,。;、]/)) {
      if (
        !/不清楚|未知|不确定|待核|不详|不知道|未核实|(?:未|不|没|没有|不能|无法)(?:确认|核实)|[?]/.test(
          part,
        )
      )
        continue
      if (/合约/.test(part)) delete f.contract
      if (/关联业务|副卡|宽带/.test(part)) delete f.linked
      if (/归属地|本地网/.test(part)) delete f.region
      if (/原运营商/.test(part)) delete f.carrier
      if (/原月|原套餐|全年/.test(part)) delete f.stable
      if (/费用|解约费|违约金/.test(part)) delete f.verified
    }
    const parts = [f.penalty, f.linkedCost, f.extra]
    const incomplete = [...parts, f.total].includes('')
    const sum = parts.reduce((acc, v) => acc + cents(Number(v ?? 0)), 0)
    if (incomplete || (!f.total && !f.penalty)) {
      return (
        '还需核实解约费和全部新增费用（没有请填 0 元），或填写含解约费的全部新增费用总额。' +
        (!f.old ? '请补充原月实付。' : '') +
        (!f.region ? '请补充原号码归属地。' : '')
      )
    }
    if (f.total && cents(Number(f.total)) < sum)
      return '全部新增费用低于已知分项，请核实含解约费的总额。'
    const fee = f.total || (sum / 100).toFixed(2)
    const { cost, issues } = assessSwitch(offer, f.old || '', fee, {
      region: f.region || '',
      carrier: f.carrier || '',
      contract: f.contract || '',
      linked: f.linked || '',
      confirmed: !!f.stable && !!f.verified,
    })
    return cost
      ? offerName(offer) +
          ' · 按已核实条件试算 12 个月，原套餐 ' +
          yuan(cents(cost.old)) +
          '，转入后含新增费用 ' +
          yuan(cents(cost.sum)) +
          '（其中全部新增费用 ' +
          yuan(cents(Number(fee))) +
          '）' +
          '，差额（转入后减原套餐）' +
          yuan(cents(cost.diff)) +
          '。仍需核实携出资格与权益变化。'
      : '暂不能判断能否省钱。' + issues.join('。') + '。'
  }
  amount(
    'rate',
    /基础佣金|单张结算收益|每单收益|每张收益|单张佣金|单笔佣金|每(?:个?有效单|单|张卡?)佣金|(?<!加|涨)佣金|单价|(?:^|[,。;、])每(?:个?有效单|单|张卡?)(?:拿|赚)?/,
  )
  // Original volume is the baseline for comparison, never the forecast.
  if (
    !amount(
      'n',
      /(?:预计|活动)(?:有效单量?|单量|销量|出单?|卖出?|成交)|(?<!原|原来|原计划|原有|每|每个)(?:有效单量?|(?<!有效)单量|销量)/,
    )
  ) {
    const n = q.match(
      /(?:^|[,。;、]|预计)([0-9]{1,6})(?:个有效单|有效单|单|张)/,
    )
    if (n) f.n = n[1]
  }
  const unit = f.rate ?? (offers.length === 1 ? offers[0].commission : '')
  const need = (labels: Record<string, string>) =>
    Object.entries(labels)
      .filter(([key]) => (key === 'rate' ? !unit : !f[key]))
      .map(([, v]) => v)
  const common = { rate: '基础佣金（元）', n: '预计有效单量' }
  const base = cents(+unit)
  const description =
    '内部试算 · 按 ' + f.n + ' 单、每单 ' + yuan(base) + ' 计算，不写入账本。\n'
  if (tool === 'calculateCommissionTier') {
    amount('target', /门槛|达标量|满|达到/)
    amount('bonus', /加佣金?|涨佣金?|额外奖励|每单加|每张加|每单涨|每张涨|多给/)
    const missing = need({
      ...common,
      target: '门槛（单）',
      bonus: '每单加佣（元）',
    })
    if (missing.length) return '请补充' + missing.join('、') + '。'
    const r = tiers(+f.n, +f.target, base, cents(+f.bonus))
    return (
      description +
      '门槛 ' +
      f.target +
      ' 单，加佣 ' +
      yuan(cents(+f.bonus)) +
      '。普通方案 ' +
      yuan(r.ordinary) +
      '，达标全量 ' +
      yuan(r.all) +
      '，只加超额部分 ' +
      yuan(r.extra) +
      '。需与上游确认口径。'
    )
  }
  amount('percent', /预计结算比例|结算比例|结算率/)
  amount('cost', /每单成本|单张成本|每单让利|每张让利|让利|单笔成本/)
  amount('fixed', /固定成本|固定支出|固定投入/)
  amount('original', /原(?:计划|有|来)?(?:有效单量?|销量|单量|卖出?)|原计划/)
  const missing = need({
    ...common,
    percent: '结算比例（%）',
    cost: '每单成本（元）',
    fixed: '固定成本（元）',
    original: '原单量',
  })
  if (missing.length)
    return '请补充' + missing.join('、') + '，没有成本请明确填 0。'
  if (!Number.isSafeInteger(+f.original)) throw Error('原单量请填整数。')
  const r = activity(
    +f.n,
    base,
    +f.percent,
    cents(+f.cost),
    cents(+f.fixed),
    base * +f.original,
  )
  return (
    description +
    '按结算比例 ' +
    f.percent +
    '%、每单成本 ' +
    yuan(cents(+f.cost)) +
    '、固定成本 ' +
    yuan(cents(+f.fixed)) +
    '，预计投入 ' +
    yuan(r.investment) +
    '，预计净收益 ' +
    yuan(r.profit) +
    '。' +
    (r.maintain === null
      ? '单笔贡献不为正，增加销量无法提高收益。'
      : '保本需 ' +
        r.breakEven +
        ' 单，要维持原 ' +
        f.original +
        ' 单全额结算收益需 ' +
        r.maintain +
        ' 单。')
  )
}
