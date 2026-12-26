import assert from 'node:assert/strict'
import { test } from 'node:test'
import { intake } from '../lib/intake'
import { parsePolicy } from '../lib/policy'
import { lines } from '../lib/recognize'
import { matchesRegion, regionsIn } from '../lib/regions'
import { composeCopy, config } from '../lib/services'
import { expired, priceText } from '../lib/shared'

const sample = '北京联通校园卡，每月60GB全国通用流量，'
const cfg = config({ text: 'local', vision: 'local', image: 'local' })
const read = (raw: string) =>
  intake({ raw, source: '电话转述', demo: true, vendor: '测试' }, cfg)
const check = (suffix: string, now?: number) =>
  parsePolicy(sample + suffix, undefined, now)
const problems = (r: ReturnType<typeof parsePolicy>) => [
  ...r.blocks,
  ...r.issues,
]
const ready = (r: ReturnType<typeof parsePolicy>) =>
  assert.deepEqual(problems(r), [])

test('D2-01 · 年费、包期与阶段价格必须有周期证据', () => {
  for (const [source, expected] of [
    ['年费500元，一次性支付', '500 元 / 一年'],
    ['两年总价800元，一次付清', '800 元 / 两年'],
    ['一次性支付800元包两年', '800 元 / 两年'],
    ['一年500元，一次付清', '500 元 / 一年'],
  ]) {
    const r = check(source)
    ready(r)
    assert.equal(priceText(r.plan), expected)
    assert.ok(r.plan.conditions.includes('一次性支付'))
  }
  const sentence = '两年总价800元'
  const model = parsePolicy(sample + sentence + '，一次付清', {
    internal: [],
    fields: [sentence],
    missing: [],
    conflicts: [],
  })
  ready(model)
  assert.equal(model.plan.unit, '元 / 两年')
  for (const phrase of [
    '首月19元',
    '前半年月租29元',
    '一次性支付500元',
    '总价500元',
    '年费500元',
    '19元',
    '办理费29元',
    '首年优惠价29元/月',
    '月租29元，另收30元',
  ])
    assert.ok(problems(check(phrase)).length, phrase)
  const promo = check('前半年月租29元，到期恢复39元/月')
  ready(promo)
  assert.equal(promo.plan.duration, '前6个月')
})

test('D2-02、05 · 佣金额与天数分开识别，多档和无明确客户价格要求核实', async () => {
  for (const text of [
    '上游给代理330元',
    '代理佣金30天后结算330元',
    '渠道结算价330元',
    '代理拿330元',
  ]) {
    const [o] = await read(sample + text)
    assert.ok(o.review.issues.length)
    assert.equal(o.review.plan.price, '')
    const [priced] = await read(sample + '月租29元，' + text)
    ready(priced.review)
    assert.doesNotMatch(
      composeCopy(priced.review.plan, '您好'),
      /330|结算|代理/,
    )
  }
  const [paid] = await read(sample + '月租29元，代理佣金30天后结算330元')
  assert.equal(paid.commission, '330')
  assert.equal(paid.review.plan.price, '29')
  for (const phrase of [
    '代理佣金330元或430元',
    '代理佣金330.555元',
    '佣金330元、430元',
    '佣金330或430元',
    '代理佣金330元，50单后430元',
  ]) {
    const [o] = await read(sample + '月租29元，' + phrase)
    assert.ok(problems(o.review).length, phrase)
  }
  const [unknown] = await read(sample + '月租29元，代理佣金30天后结算')
  ready(unknown.review)
  assert.equal(unknown.commission, '')
})
test('D2-05 · 内部佣金别名识别单价，百分比、冲突和归属不明须核实', async () => {
  const priced = (term: string) => read(sample + '月租29元，' + term)
  for (const label of ['渠道费', '返点', '代理奖励']) {
    await assert.rejects(
      read(sample + '一年版一次付500元，两年版一次付800元，' + label + '330元'),
      /佣金无法逐款匹配/,
    )
  }
  for (const term of [
    '渠道费330元',
    '返点330元',
    '代理奖励330元',
    '代理奖励30天后结算330元，未激活扣回20元',
  ]) {
    const [o] = await priced(term)
    ready(o.review)
    assert.equal(o.commission, '330', term)
    assert.equal(o.review.plan.price, '29')
    assert.doesNotMatch(
      composeCopy(o.review.plan, '您好'),
      /330|渠道费|返点|代理奖励|结算|扣回/,
    )
  }
  for (const term of [
    '渠道费330',
    '渠道费330/单',
    '代理奖励330次月结',
    '代理收益330元',
    '上游结算330元',
    '渠道价330元',
    '返点5%',
    '代理奖励330元或430元',
    '渠道费330元，返点20元',
    '佣金330元，代理奖励50元',
    '客户返点80元',
    '代理奖励扣回20元',
  ]) {
    const [o] = await priced(term)
    assert.equal(o.commission, '', term)
    assert.match(o.review.issues.join(''), /核实.*佣金/, term)
  }
  const [noRate] = await priced('代理奖励30天后结算，未激活扣回20元')
  ready(noRate.review)
  assert.equal(noRate.commission, '')
})
test('D2-03 · 公众费用与内部条款混在一起时保留办理限制或暂停确认', () => {
  const r = check(
    '月租29元，需首充100元且签约24个月。提前退订需支付违约金300元。',
  )
  ready(r)
  for (const word of ['首充100元', '签约24个月', '违约金300元']) {
    assert.ok(r.plan.conditions.join('').includes(word))
    assert.ok(r.proof['办理条件'].includes(word))
  }
  const mixed = check('月租29元，合约期24个月（佣金330元），必须出示学生证')
  ready(mixed)
  assert.match(mixed.plan.conditions.join(''), /合约期24个月.*学生证/)
  assert.doesNotMatch(JSON.stringify(mixed), /330/)
  assert.ok(problems(check('月租29元，激活前需缴押金')).length)
})
test('D2-04 · 北京时间中文截止时刻和不完整日期不得静默忽略', () => {
  const now = Date.parse('2026-12-25T19:30:00+08:00')
  for (const phrase of [
    '活动截至2026年12月25日18点',
    '活动截止2026年12月25日18时30分',
    '办理截止2026年12月25日下午6点半',
    '活动截止2026-12-25 18:30',
    '活动截止2026年12月24日（佣金330元）',
  ]) {
    const review = check('月租29元，' + phrase, now)
    assert.ok(expired(review.plan, now), phrase)
    assert.match(review.blocks.join(''), /过期/)
  }
  ready(check('月租29元，活动截至2026年12月25日', now))
  ready(check('月租29元，活动有效至12月29日\n活动截止2026年12月29日', now))
  for (const phrase of [
    '活动有效至12月20日',
    '活动2026年12月1日开始至12月20日',
    '活动2026年12月1日开始至31号',
    '办理至12月31日',
    '活动截止2026-02-30',
    '活动截止2026年12月25日25点',
  ])
    assert.ok(problems(check('月租29元，' + phrase, now)).length, phrase)
})
test('D2-08 · OCR 主表外的共同首充和截止脚注保留，未核实前不得过审', async () => {
  const rows: [string, number, number][] = [
    ['资费详情', 0.5, 0.1],
    ['佣金价格', 0.85, 0.1],
    ['联通校园卡', 0.05, 0.3],
    ['每月60G全国流量', 0.25, 0.2],
    ['一次付500元一年', 0.5, 0.2],
    ['330', 0.85, 0.2],
    ['每月60G全国流量', 0.25, 0.4],
    ['一次付800元两年', 0.5, 0.4],
    ['430', 0.85, 0.4],
    ['两款均需首充100元', 0.1, 0.6],
    ['活动截止2025年12月31日', 0.1, 0.68],
  ]
  const result = lines(
    rows.map(([text, x, y]) => ({ text, x, y, h: 0.02, score: 1 })),
  )
  assert.match(result, /首充100元/)
  assert.match(result, /截止2025/)
  const offers = await read(result)
  assert.equal(offers.length, 2)
  for (const o of offers) assert.ok(problems(o.review).length)
})
test('D2-09 · 北京联通携入移动，首月费用不明时停止，补齐后保留三段价格', async () => {
  const raw =
    '北京联通携号转网到北京移动，限北京本地网号码，每月40GB全国通用流量、300分钟国内通话。'
  for (const heading of [
    raw,
    raw.replace('北京联通携号转网到北京移动', '北京移动携转，原联通用户'),
  ]) {
    const [o] = await read(heading + '月租49元')
    ready(o.review)
    assert.equal(o.review.plan.carrier, '中国移动')
    assert.equal(o.review.plan.fromCarrier, '中国联通')
    assert.equal(o.numberRegion, '北京')
    assert.match(o.review.plan.conditions.join(''), /联通/)
  }
  assert.ok(
    problems(
      (
        await read(
          raw.replace('联通携号转网到', '联通和') + '携号转网，月租49元',
        )
      )[0].review,
    ).length,
  )
  const promo = raw + '激活次月起优惠6个月月租29元，到期恢复69元。'
  assert.match((await read(promo))[0].review.issues.join(''), /首月/)
  const [o] = await read(promo + '首月实付49元')
  ready(o.review)
  assert.equal(o.review.plan.firstMonth, '49')
  assert.equal(o.review.plan.duration, '次月起6个月')
  assert.match(priceText(o.review.plan), /49.*29.*69/)
})
test('D2-10 · 区分号码归属地、办理和激活，多地匹配不放宽省份', async () => {
  const [o] = await read(
    sample + '月租29元，仅限南京、苏州办理，限上海本地网号码，在南京激活。',
  )
  ready(o.review)
  assert.deepEqual(
    [o.region, o.numberRegion, o.activation],
    ['南京、苏州', '上海', '南京'],
  )
  assert.match(o.review.plan.conditions.join(''), /南京、苏州办理/)
  assert.deepEqual(regionsIn('江苏省南京市'), ['南京'])
  assert.equal(matchesRegion('江苏', '南京市'), true)
  assert.equal(matchesRegion(o.region, '苏州'), true)
  assert.equal(matchesRegion(o.region, '江苏'), false)
  assert.equal(matchesRegion(o.region, '北京'), false)
  assert.equal(matchesRegion(o.region, '还不知道'), false)
  assert.ok(
    problems((await read(sample + '月租29元，办理地区某县'))[0].review).length,
  )
})

test('D2-10 · 同一句不同地名也要分清用途', async () => {
  for (const phrase of [
    '北京办理上海激活',
    '限北京办理且需在上海激活',
    '办理地北京激活地上海',
  ]) {
    const [o] = await read(sample + '月租29元，' + phrase)
    ready(o.review)
    assert.equal(o.region, '北京')
    assert.equal(o.activation, '上海')
  }
  const [o] = await read(sample + '月租29元，限北京手机号在上海办理')
  ready(o.review)
  assert.equal(o.numberRegion, '北京')
  assert.equal(o.region, '上海')
  assert.equal(matchesRegion('北京', '非北京'), false)
})
