import assert from 'node:assert/strict'
import test from 'node:test'
import {
  parseGoal,
  missingGoal,
  previewSettings,
  planningQuestion,
} from '../lib/agent-goal'
import type { Goal } from '../lib/work'

const today = '2026-12-31'
const base = { group: 0, ids: ['current'] }
const first = parseGoal(
  '北京高校迎新，三个新生群，7 天想卖 20 张校园卡',
  base,
  {},
  today,
)
const plan = parseGoal('预算 300 元，优先考虑首次付款压力', first)

test('E 缺预算直接按零元预览，用户明确零预算后不再提示默认值', () => {
  assert.deepEqual(missingGoal(first), [])
  assert.equal(planningQuestion(first, today), '')
  assert.deepEqual(previewSettings(first), {
    budget: 0,
    days: 7,
    target: 20,
    channels: ['新生群'],
    note: '已按默认 0 预算生成，如需调整直接告诉我。',
  })
  assert.deepEqual(plan, {
    ...base,
    start: today,
    kind: '校园卡新开',
    city: '北京',
    channels: ['新生群'],
    target: 20,
    days: 7,
    budget: 300,
    focus: '优先考虑首次付款压力',
  })
  const explicit = parseGoal('0', first)
  assert.equal(explicit.budget, 0)
  assert.equal(previewSettings(explicit).note, '')
  const edited = parseGoal('改成3天/0预算/不做地推', plan)
  assert.deepEqual(edited, {
    ...plan,
    days: 3,
    budget: 0,
    excludedChannels: ['线下地推'],
  })
  assert.deepEqual(missingGoal(edited), [])
  assert.equal(first.budget, undefined)
})

test('E 新生群属于渠道，不能由渠道猜卡种和推广地区', () => {
  const goal = parseGoal('我有三个新生群，预算300元，想在7天内卖20张卡', base, {
    city: '北京',
  })
  assert.deepEqual(missingGoal(goal), ['业务类型', '推广地区'])
  assert.deepEqual(missingGoal(parseGoal('北京', goal)), ['业务类型'])
  assert.deepEqual(missingGoal(parseGoal('在北京卖校园卡', goal)), [])
  assert.deepEqual(
    parseGoal('北京高校新生群推广流量卡', base).kind,
    '流量卡新开',
  )
  assert.equal(parseGoal('新生群推政企卡', base).kind, '政企卡新开')
  assert.equal(parseGoal('不做校园卡了，改推流量卡', plan).kind, '流量卡新开')
})

test('E 归属地独立于推广地、办理地和激活地', () => {
  const goal = parseGoal(
    '北京联通携转到北京移动，朋友圈，3天10单，预算0',
    { group: 1 },
    { numberRegion: '北京' },
  )
  assert.deepEqual(missingGoal(goal), ['原号码归属地'])
  const reply = parseGoal('天津', goal)
  assert.equal(reply.city, '北京')
  assert.equal(reply.numberRegion, '天津')
  assert.deepEqual(missingGoal(reply), [])
  assert.equal(parseGoal('归属地不清楚', reply).numberRegion, undefined)
  const regional = parseGoal(
    '河北省石家庄市推广，江苏省南京市办理，浙江省杭州市激活，原号河北省唐山市',
    reply,
  )
  assert.deepEqual(regional, {
    ...reply,
    city: '石家庄',
    applyCity: '南京',
    activationCity: '杭州',
    numberRegion: '唐山',
  })
  assert.deepEqual(
    parseGoal('办理地上海，激活地北京，原号码归属地北京', regional),
    {
      ...regional,
      applyCity: '上海',
      activationCity: '北京',
      numberRegion: '北京',
    },
  )
})

test('E 渠道可追加或替换，清空后直接预览且不重新推荐已排除的渠道', () => {
  const added = parseGoal('添加地推、朋友圈、校园墙和表白墙', plan)
  assert.deepEqual(added.channels, ['新生群', '线下地推', '朋友圈', '校园墙'])
  const removed = parseGoal('不做地推和校园墙', added)
  assert.deepEqual(removed.channels, ['新生群', '朋友圈'])
  const only = parseGoal('改成只发小红书和抖音', removed)
  assert.deepEqual(only.channels, ['小红书', '抖音'])
  const cleared = parseGoal('不发小红书和抖音', only)
  assert.deepEqual(missingGoal(cleared), [])
  assert.equal(planningQuestion(cleared, today), '')
  const preview = previewSettings(cleared)
  assert.deepEqual(preview.channels, ['朋友圈'])
  assert.match(preview.note, /朋友圈/)
  assert.deepEqual(cleared.channels, [])
  const next = parseGoal('朋友圈也不发，改用微信群', cleared)
  assert.deepEqual(previewSettings(next).channels, ['微信群'])
  assert.equal(previewSettings(next).note, '')
  assert.deepEqual(
    parseGoal('推广到海外平台', {}, { channels: ['朋友圈'] }).channels,
    undefined,
  )
})

test('E 工具建议不能改写身份、政策、渠道、金额或目标，敏感文本不会进入偏好', () => {
  const fake = {
    group: 1,
    ids: ['another'],
    name: '外来任务',
    channels: ['抖音'],
    city: '南京',
    budget: 888,
    target: 200,
    focus: '佣金500元，电话13800000000',
    days: 7,
    start: '2030-11-01',
  }
  const parsed = parseGoal(
    '我的预算是0元，佣金500元，电话13800000000',
    base,
    fake,
    today,
  )
  assert.deepEqual(parsed, { ...base, budget: 0, start: today })
  assert.equal(
    parseGoal('首次付款和月租中，优先月租', plan, { focus: '月租' }).focus,
    '优先考虑月租',
  )
  const unrelated = parseGoal(
    '佣金330元，一次性支付500元，另一款800元，想出4张海报',
    base,
  )
  assert.equal(unrelated.budget, undefined)
  assert.equal(unrelated.target, undefined)
})

test('E 显式日期、相对日期和跨年计算，无效日期须重填', () => {
  for (const [message, start] of [
    ['明天开始', '2027-01-01'],
    ['后天', '2027-01-02'],
    ['下周一开始', '2027-01-04'],
    ['2027年9月1日开始', '2027-09-01'],
    ['从2028-02-29开始', '2028-02-29'],
  ])
    assert.equal(parseGoal(message, plan, {}, today).start, start)
  assert.deepEqual(missingGoal(parseGoal('2027年2月29日开始', plan)), [
    '开始日期',
  ])
})

test('E 含糊的预算、非法新目标不能沿用旧预览里的值', () => {
  for (const text of [
    '预算300还是500',
    '预算没想好',
    '预算-300',
    '没有预算上限',
  ])
    assert.equal(parseGoal(text, plan).budget, undefined)
  assert.equal(parseGoal('目标改成-10单', plan).target, undefined)
  assert.equal(parseGoal('改成5天', plan).days, undefined)
  assert.equal(parseGoal('预算为零', plan).budget, 0)
  assert.equal(
    parseGoal('不要考虑地推，优先考虑首次付款压力', plan).focus,
    '优先考虑首次付款压力',
  )
  assert.equal(
    parseGoal('不考虑首次付款压力，改看月租', plan).focus,
    '优先考虑月租',
  )
})

test('E 口语数字与金额精度，预算、周期和单量可用默认值，卡种仍需核实', () => {
  const g = parseGoal(
    '我有三个新生群，在北京高校推一周校园卡，目标二十个有效单，预算三百元',
    base,
    {},
    today,
  )
  assert.equal(g.days, 7)
  assert.equal(g.target, 20)
  assert.equal(g.budget, 300)
  assert.equal(parseGoal('三个新生群', base).target, undefined)
  for (const [text, amount] of [
    ['零预算', 0],
    ['预算两百', 200],
    ['预算3,000元', 3000],
    ['预算1万元', 10000],
    ['不花钱', 0],
    ['预算控制在300.25元', 300.25],
  ] as const)
    assert.equal(parseGoal(text, g).budget, amount)
  for (const patch of [
    { budget: -1 },
    { budget: 0.001 },
    { budget: Number.NaN },
    { target: 0 },
    { target: 100001 },
    { days: 4 },
    { channels: ['非法渠道'] },
  ] satisfies Partial<Goal>[]) {
    const invalid = { ...g, ...patch }
    assert.equal(planningQuestion(invalid, today), '')
    const settings = previewSettings(invalid)
    if ('budget' in patch) assert.equal(settings.budget, 0)
    if ('target' in patch) assert.equal(settings.target, 20)
    if ('days' in patch) assert.equal(settings.days, 7)
    if ('channels' in patch) assert.deepEqual(settings.channels, ['朋友圈'])
  }
  const minimal = parseGoal('北京新生群推校园卡', base, {}, today)
  assert.equal(planningQuestion(minimal, today), '')
  assert.deepEqual(previewSettings(minimal), {
    budget: 0,
    days: 7,
    target: 20,
    channels: ['新生群'],
    note: '已按默认 0 预算 / 7 天 / 目标 20 单生成，如需调整直接告诉我。',
  })
  const unknown = { ...minimal, kind: '未知业务' }
  assert.deepEqual(missingGoal(unknown), ['业务类型'])
  assert.match(planningQuestion(unknown, today), /哪类卡/)
  assert.doesNotMatch(planningQuestion(unknown, today), /预算|周期|目标|渠道/)
})

test('E 预览默认值只用于预览，补充条件后不继承之前建议的渠道', () => {
  const g = parseGoal('我想推校园卡，不发朋友圈', base, {}, today)
  assert.equal(planningQuestion(g, today), '推广地区是哪个城市？')
  const ready = parseGoal('北京', g)
  assert.equal(planningQuestion(ready, today), '')
  const preview = previewSettings(ready)
  assert.deepEqual(preview.channels, ['微信群'])
  assert.match(preview.note, /0 预算 \/ 7 天 \/ 目标 20 单/)
  assert.equal(ready.budget, undefined)
  assert.deepEqual(ready.channels, [])
  const updated = previewSettings(
    parseGoal('在新生群发，目标10单，3天，预算为零', ready),
  )
  assert.deepEqual(updated, {
    budget: 0,
    days: 3,
    target: 10,
    channels: ['新生群'],
    note: '',
  })
})
test('E 携转原号码归属地允许简短回答，过期开始日仍需核实', () => {
  const pending = parseGoal(
    '我想在北京推广携号转网，先发朋友圈',
    base,
    {},
    today,
  )
  assert.match(planningQuestion(pending, today), /原号码归属地/)
  const supplied = parseGoal('也是北京的', pending)
  assert.equal(supplied.numberRegion, '北京')
  assert.equal(planningQuestion(supplied, today), '')
  assert.match(
    planningQuestion(parseGoal('昨天开始', supplied, {}, today), today),
    /有效期/,
  )
})
