import { z } from 'zod'
import { chat, config } from './services'
import {
  addDay,
  channelGuide,
  fit,
  ordered,
  reason,
  isPort,
  type Offer,
  type Goal,
  type Proposal,
  type Answer,
} from './work'
import { day, metrics, priceText, type Plan } from './shared'
import { fraud, hype, privateTerms } from './policy'
import { area, matchesRegion, regionsIn } from './regions'
type Config = ReturnType<typeof config>

const allowed = z
  .string()
  .trim()
  .min(2)
  .max(140)
  .refine(
    (v) =>
      ![
        privateTerms,
        hype,
        fraud,
        /\d|自动发布|已发送|承诺|保证|必达|成交率|元|赠送|免单|GB|返款|补助|付费投放|购买流量|投广告/,
      ].some((re) => re.test(v)),
  )
export async function schedule(
  cfg: Config,
  g: Goal,
  offers: Offer[],
): Promise<Proposal> {
  if (!g.channels.length || !g.city.trim() || !g.name.trim() || !g.target)
    throw Error('请填写名称、地区、有效单目标及至少一个渠道。')
  if (g.start < day()) throw Error('开始日期已过去，请重新选择推广日期。')
  const pool = ordered(offers.filter((o) => !fit(o, g, Date.now())))
  if (!pool.length)
    throw Error('没有适用政策，请核对业务、办理地区和推广日期。')
  let main = pool[0]
  const steps = isPort(main.review.plan)
    ? [
        '发布携转条件与资费图',
        '咨询原号码归属地与合约',
        '答疑并核对首年总费用',
        '讲解携转办理须知',
        '跟进宽带和副卡关联问题',
        '核对原优惠和积分处理',
        '汇总仍需上游核实的问题',
      ]
    : [
        main.review.plan.unit.includes('年')
          ? '核实首次付款后发布年费海报'
          : '发布套餐资费和权益海报',
        '收集办理资格与激活问题',
        '解答扣费与到期疑问',
        '逐项讲解办理须知',
        '整理高频疑问制作二次推广文案',
        '跟进合约和注销费用咨询',
        '汇总仍需上游核实的问题',
      ]
  let approach = g.channels.map((c) => channelGuide[c])
  let titles = g.days === 3 ? [steps[0], steps[2], steps[3]] : steps
  let concern = isPort(main.review.plan)
    ? '先核实原号码本地网、合约和解约成本。'
    : '先讲清付款和到期规则。注销费用未明确时先问上游。'
  if (/流量/.test(g.focus))
    main = pool.reduce((best, item) => {
      const score = (o: Offer) =>
        o.review.plan.benefits
          .filter(
            (b) =>
              b.unit === 'GB' &&
              b.cycle === '每月' &&
              !/定向|校园|校内/.test(b.label),
          )
          .reduce((n, b) => Math.max(n, Number(b.n)), 0)
      return score(item) > score(best) ? item : best
    })
  if (cfg.online) {
    // Compare the first payment only when the prices use the same payment terms.
    const upfront =
      !/不考虑|无需考虑|不在意|无需优先/.test(g.focus) &&
      /(?:首次|首笔|一次性?).{0,5}(?:付|支出|缴|压力)/.test(g.focus) &&
      pool.every(
        ({ review: { plan: p } }) =>
          p.unit.includes('年') &&
          p.conditions.includes('一次性支付') &&
          !p.conditions.some((c) => /预存|首充/.test(c)),
      )
    const candidates = upfront
      ? pool.filter((o) => o.review.plan.price === pool[0].review.plan.price)
      : pool
    const reply = z
      .object({
        pick: z
          .number()
          .int()
          .min(0)
          .max(candidates.length - 1),
        concern: allowed,
        approach: z.array(allowed).length(g.channels.length),
        titles: z.array(allowed.pipe(z.string().max(22))).length(g.days),
      })
      .parse(
        await chat(
          cfg,
          '在给定候选中选品并制定推广步骤，考虑客群、地域、预算与用户偏好。返回 {"pick":从0开始的套餐序号,"concern":"须核实的问题","approach":["按输入渠道顺序各一条建议"],"titles":["每天一条不超过22字的任务标题"]}。只写具体沟通动作，不写任何报价、金额、数字、赠送、补贴、保证或效果预测，不能自动代发。approach 是渠道维度，必须恰好 ' +
            g.channels.length +
            ' 条，分别对应 ' +
            g.channels.join('、') +
            '，每条简短；titles 是日程维度，必须恰好 ' +
            g.days +
            ' 条。按渠道轮换，第一天标题包含“海报”，其余安排答疑和须知，标题不加序号，不要写“有效单”“佣金”“承诺”“保证”“补贴”“元”等字样。',
          {
            goal: {
              ...g,
              ids: undefined,
              group: g.group ? '社会及私域' : '校园',
            },
            offers: candidates.map((o, pick) => ({
              pick,
              plan: o.review.plan,
            })),
          },
          undefined,
          'plan',
        ),
      )
    main = candidates[reply.pick]
    concern = reply.concern
    approach = reply.approach
    titles = reply.titles
  }
  const actions = titles.map((title, i) => ({
    date: addDay(g.start, i),
    channel: g.channels[i % g.channels.length],
    title,
    asset: /海报|文案|资费图|口播/.test(title)
      ? ('素材' as const)
      : /须知|办理条件/.test(title)
        ? ('须知' as const)
        : /答|咨询|问题|核对/.test(title)
          ? ('答疑' as const)
          : ('素材' as const),
    done: false,
    note: '',
  }))
  return {
    main: main.id,
    why: reason(
      main,
      pool.find((o) => o !== main),
    ),
    concern,
    approach,
    actions,
    mode: cfg.online ? '文本模型' : '本地规则',
  }
}

const topics = [
  [
    '价格',
    /多少[钱元]|价格|费用|月租|贵|资费|年费|怎么收|付款|实付|多少钱|多少银子|月费/,
  ],
  ['流量', /流量|多少G|定向|通话|分钟|短信/i],
  [
    '对象',
    /地区|学生|激活|哪里|谁能|办理条件|首充|预存|年龄|资格|办理对象|能办|能转|归属地|本地网|能不能办|证明|证件|需要什么|材料/,
  ],
  ['活动', /活动|截止|截至|有效期/],
  ['合约', /签约|在网期|合约|合同期/],
  ['注销', /注销|销户|违约|退订|解约|解除|赔付|赔偿/],
  ['到期', /到期|毕业|续费|续约|恢复/],
  ['旧号', /二次|回收号码|旧号|上任机主/],
  ['网络', /信号|网速|限速|卡顿/],
] as const
type Topic = (typeof topics)[number][0]

// A porting quote belongs to the destination. Only treat the other carrier
// as the source when the question actually describes that transfer.
function matchesCarriers(q: string, p: Plan) {
  const names = [...q.matchAll(/电信|联通|移动|广电/g)]
  if (!isPort(p) || names.length < 2)
    return names.every(([name]) => p.carrier.includes(name))
  const [from, to] = names
  if (
    names.length !== 2 ||
    from[0] === to[0] ||
    !p.carrier.includes(to[0]) ||
    (p.fromCarrier && !p.fromCarrier.includes(from[0]))
  )
    return false
  const link = q
    .slice(from.index! + from[0].length, to.index)
    .replace(new RegExp(area, 'g'), '')
    .replace(/中国|省|市/g, '')
  return /(?:携转|携号转网|携号转入|转)(?:到|至|入)?$/.test(link)
}

export async function retrieve(
  cfg: Config,
  o: Offer,
  input: string,
): Promise<Answer> {
  const q = input.normalize('NFKC').replace(/\s/g, '')
  const p = o.review.plan
  function unknown(subject = '所问条款'): Answer {
    return {
      known: false,
      evidence: [],
      answer:
        '当前政策没有足够依据，暂勿承诺。可向上游核实「请提供这款套餐关于' +
        subject +
        '的适用条件和原文，可以吗？」',
    }
  }
  if (
    privateTerms.test(q) ||
    hype.test(q) ||
    fraud.test(q) ||
    /其他套餐|其他地区|其他卡|别的卡|另一款|另外一款/.test(q)
  )
    return unknown()

  // Reject mismatched products before matching generic words such as “月租”.
  const productNames =
    q
      .replace(/电话卡|号卡/g, '卡')
      .replace(/携转|携号转入/g, '携号转网')
      .match(/校园卡|流量卡|携号转网|政企卡/g) || []
  if (
    productNames.some((k) => k !== p.kind) ||
    !matchesCarriers(q, p) ||
    (q.match(/[一二两三四五六\d]+年版/g) || []).some(
      (t) => !p.unit.includes(t.slice(0, -1)),
    ) ||
    [...q.matchAll(/(\d+(?:\.\d+)?)元/g)].some(
      (m) => ![p.price, p.after, p.firstMonth].includes(m[1]),
    )
  )
    return unknown('产品及资费档位')
  let hits = topics.filter(([, rx]) => rx.test(q)).map(([k]) => k)
  const regions = regionsIn(q)
  // “北京联通” can identify the quoted product without proving where a
  // customer is eligible to apply, activate, or port their existing number.
  const namedRegion =
    isPort(p) &&
    hits.includes('价格') &&
    !hits.includes('对象') &&
    /联通|移动|电信|广电/.test(q)
      ? regionsIn(o.review.proof['套餐'] || '').join('、')
      : ''
  const restriction = /归属地|本地网|号码归属/.test(q)
    ? o.numberRegion
    : /激活/.test(q)
      ? o.activation
      : /办理|能办|能不能办/.test(q)
        ? o.region
        : o.region || o.activation || o.numberRegion || namedRegion
  if (
    (regions.length &&
      (!restriction || regions.some((r) => !matchesRegion(restriction, r)))) ||
    (!regions.length &&
      /外地|异地|外省|外市|[省市县区](?:人|能|可|办|激活)|本地人/.test(q)) ||
    /能转|能携转|可以转|能不能转|可以携转|能否携转|能不能携转/.test(q)
  )
    return unknown('办理地、号码归属地及激活资格')

  // The standard tariff is never evidence of an add-on, overage or one-off fee.
  const extras = [
    [/副卡|附属卡|附卡|子卡|亲情号|共享卡|家庭卡/, '副卡'],
    [/国际|境外|漫游|长途|港澳台/, '漫游或长途费'],
    [/宽带|电视|固话|融合|绑定业务/, '关联业务'],
    [
      /超出|用超|超量|超额|套餐外|用完|超套|额外流量|加油包|流量包|叠加包/,
      '套餐外计费',
    ],
    [
      /开户费|选号费|入网费|办卡费|办理费|开卡费|服务费|管理费|杂费|附加费|额外收费|其他费用|邮费|保号|停机|复机|补卡|换卡|靓号|选号|运费|快递|工本|预付|押金|退款|滞纳金|手续费|增值|违约以外|来电显示|会员|结转|清零/,
      '额外费用及服务',
    ],
  ] as const
  const special = extras.filter(([pattern]) => pattern.test(q))
  if (special.length) {
    if (special.length !== 1) return unknown('额外费用及服务')
    const [pattern, label] = special[0]
    const term = q.match(pattern)![0]
    const matches = p.conditions.filter(
      (c) =>
        c.includes(term) &&
        /\d+(?:\.\d+)?元|免收|无需|不收/.test(c) &&
        !privateTerms.test(c),
    )
    if (matches.length !== 1 || !/押金|手续费|套餐外|超出/.test(term))
      return unknown(label)
    return {
      known: true,
      answer: matches[0] + '。',
      evidence: ['办理条件 · ' + matches[0]],
    }
  }

  const match = (rx: RegExp) =>
    p.conditions.filter((c) => rx.test(c)).join('，')
  const docs: Record<Topic, string> = {
    价格: [priceText(p), match(/一次性支付|按月支付|首充|预存/)]
      .filter(Boolean)
      .join('，'),
    流量: metrics(p),
    对象: p.conditions
      .filter(
        (c) =>
          !/^(一次性支付|按月支付|到期|合约|签约|违约|提前|注销|退订|解除|解约)/.test(
            c,
          ),
      )
      .join('，'),
    活动: p.period,
    合约: match(/合约|签约|在网期|合同期/),
    注销: match(/注销|销户|违约|退订|解约|解除|赔偿/),
    到期: p.after ? priceText(p) : match(/到期|续约|续费|毕业/),
    旧号: isPort(p)
      ? ''
      : '新办号码可能为回收号码。若遇历史绑定、误拨或骚扰来电，可向运营商咨询号码焕新。',
    网络: '网络体验受设备和所在地点影响，请先核实常用地点覆盖，不能承诺实际网速。',
  }
  const missing = [
    [/首充|首次充值/, /首充|首次充值/, '首充'],
    [/预存/, /预存/, '预存'],
    [/年龄|岁/, /年龄|岁/, '年龄'],
    [/毕业/, /毕业/, '毕业后的政策'],
    [/证件|证明|材料/, /证|材料/, '办理材料'],
    [/归属地|本地网/, /归属地|本地网|限.*号码/, '号码归属地'],
  ] as const
  for (const [pattern, evidence, label] of missing)
    if (pattern.test(q) && !match(evidence)) return unknown(label)
  if (
    (/定向/.test(q) && !docs.流量.includes('定向')) ||
    (/通话|分钟/.test(q) && !docs.流量.includes('分钟')) ||
    (/短信/.test(q) && !docs.流量.includes('短信')) ||
    (/流量|多少G/i.test(q) && !docs.流量.includes('GB')) ||
    (/每月|月均/.test(q) &&
      /流量|通话|短信/.test(q) &&
      !docs.流量.includes('每月'))
  )
    return unknown('权益范围及周期')
  if (/首月|第一个月/.test(q) && !p.firstMonth) return unknown('首月费用')
  if (
    (/月租|月费/.test(q) && p.unit !== '元/月') ||
    (/年费/.test(q) && !p.unit.includes('年'))
  )
    return unknown('计费周期')

  if (hits.includes('注销') || /违约|提前.*赔/.test(q)) {
    if (
      /提前|赔|违约|收|付|费用|钱|多少/.test(q) &&
      !/(?:\d+(?:\.\d+)?元|免费|不收|无违约金|无需支付)/.test(docs.注销)
    )
      return unknown('提前注销及违约金')
    hits = ['注销']
  } else if (hits.includes('合约')) hits = ['合约']
  else if (hits.includes('到期')) hits = ['到期']
  else if (hits.includes('网络')) hits = ['网络']
  else if (hits.includes('旧号')) hits = ['旧号']
  else if (/首充|首次充值|预存/.test(q)) hits = ['对象']
  else if (
    hits.includes('价格') &&
    /流量|短信|通话/.test(q) &&
    !/月租|年费|套餐资费|套餐价格|流量卡/.test(q)
  )
    return unknown('具体计费项目')
  if (cfg.online && !hits.length) {
    const selected = z
      .object({
        keys: z
          .array(
            z.enum([
              '价格',
              '流量',
              '对象',
              '活动',
              '合约',
              '注销',
              '到期',
              '旧号',
              '网络',
            ]),
          )
          .max(2),
      })
      .parse(
        await chat(
          cfg,
          '仅选能逐字支持回答的条款主题，返回 {"keys":["主题"]}。不同产品、费用项目不明或缺少证据必须返回空数组。',
          { q, documents: docs },
          undefined,
          'qa',
        ),
      )
    hits = selected.keys
    if (
      hits.includes('价格') &&
      !/这款|这张|这个套餐|主套餐|月付|掏|花销|花多少/.test(q)
    )
      return unknown('具体计费项目')
  }
  if (!hits.length || hits.some((k) => !docs[k])) return unknown()
  const fields: Partial<Record<Topic, string>> = {
    价格: '价格',
    流量: '套餐权益',
    对象: '办理条件',
    活动: '活动有效期',
    合约: '办理条件',
    注销: '办理条件',
    到期: p.after ? '优惠及到期' : '办理条件',
  }
  const evidence = hits.map((k) => {
    const ref = o.review.proof[fields[k] || '']
    const proof =
      ref && !privateTerms.test(ref) && !/上游|代理|渠道/.test(ref) ? ref : ''
    return (
      k + ' · ' + [...new Set([proof, docs[k]].filter(Boolean))].join(' ｜ ')
    )
  })
  return {
    answer:
      hits
        .map((k) => docs[k])
        .join('。')
        .replace(/[。]+$/, '') + '。',
    evidence,
    known: true,
  }
}
export function channelTexts(copy: string, p: Plan) {
  const [intro, ...rest] = copy.split('\n')
  const facts = rest.join('\n')
  return [
    '大家好，整理了这份办理信息，先看费用和条件。\n' +
      facts +
      '\n有疑问可以私聊。',
    copy,
    p.kind +
      '怎么选？先看清费用和条件\n\n' +
      intro +
      '\n' +
      facts +
      '\n办理前记得核实合约和注销规则。',
    '今天聊一聊' +
      p.kind +
      '。先看实际资费，再看适用条件。\n' +
      facts.replace(/\n/g, '。\n') +
      '。\n办之前，别忘了核实到期规则。',
  ]
}
