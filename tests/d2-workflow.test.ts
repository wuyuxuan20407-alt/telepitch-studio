import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { POST } from '../app/api/workspace/route'
import { read, save, list, offerList } from '../lib/storage'
import { randomUUID } from 'node:crypto'
import { direct } from '../lib/art-director'
import { config, polish } from '../lib/services'
import { initialBrief } from '../lib/studio'
import { day } from '../lib/shared'
import {
  port,
  showcasePolicies,
  addDay,
  compareCost,
  assessSwitch,
  fit,
  outlines,
  type Goal,
  type Offer,
} from '../lib/work'

const root = process.cwd(),
  tmp = mkdtempSync(join(tmpdir(), 'd2-flow-'))
process.chdir(tmp)
process.env.TELEPITCH_DATA_DIR = tmp
for (const k of Object.keys(process.env))
  if (/^(VISION|IMAGE|LLM|DEEPSEEK|MINIMAX|DASHSCOPE)_/.test(k))
    delete process.env[k]
after(() => {
  process.chdir(root)
  rmSync(tmp, { recursive: true, force: true })
})

async function send(op: string, params: object, code = 200) {
  const res = await POST(
    new Request('http://localhost/api/workspace', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op, ...params }),
    }),
  )
  const r = await res.json()
  assert.equal(res.status, code, op + ' ' + (r.error ?? ''))
  return r.value
}
const input = (raw: string, previous?: string) => ({
  raw,
  previous,
  source: '电话转述',
  vendor: '甲',
  demo: true,
})
async function add(raw: string, previous?: string) {
  const [id] = await send('intake', input(raw, previous))
  const o = read('offer', id)
  assert.deepEqual([...o.review.issues, ...o.review.blocks], [], raw)
  await send('confirm', { id, at: o.at, confirmed: true })
  return read('offer', id)
}
const goal = (o: Offer): Goal => ({
  name: '推广',
  channels: ['新生群'],
  city: '北京',
  kind: '校园卡新开',
  group: 0,
  ids: [o.id],
  start: day(),
  budget: 50,
  target: 10,
  days: 3,
  focus: '',
})
const raw = '中国联通校园卡，月租29元，每月60GB全国通用流量。'

test('D2 06 · 模板和四张创意共用情景短句校验，拒绝编造交易承诺', async (t) => {
  const p = (await add(raw + '激活需首充100元。')).review.plan
  const cfg = {
    ...config(),
    online: true,
    llm: { base: 'https://model.invalid', model: 'mock', key: 'test' },
  }
  let response: unknown
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      choices: [{ message: { content: JSON.stringify(response) } }],
    }),
  )
  for (const bad of [
    { title: '先用后付' },
    { sub: '随时可退' },
    { sub: '校园随用随停' },
    { intro: '全额退款' },
    { intro: '放心理解，无需押金' },
    { title: '全额退' },
    { sub: '校园相聚，随时退订' },
    { title: '领钱啦' },
    { intro: '无门槛开通' },
    { title: '校园白嫖' },
    { sub: '校园相聚，无套路' },
    { intro: '和朋友聊聊，无坑' },
    { title: '开学好礼' },
    { intro: '校园放心用' },
    { sub: '和同学聊聊，放·心用' },
  ]) {
    const words = {
      title: '青春启程',
      sub: '与好友同行',
      intro: '和朋友保持联系',
      ...bad,
    }
    response = words
    await assert.rejects(polish(cfg, p))
    response = {
      directions: ['春', '夏', '秋', '冬'].map((x) => ({
        ...words,
        scene: x + '日的校园和操场',
        accent: '#204fda',
      })),
    }
    await assert.rejects(
      direct(cfg, p, initialBrief, { audience: '校园客群', channel: '微信群' }),
    )
  }
})
test('D2 07 · 相似套餐、异地和额外费用不能代答，证件不能丢', async () => {
  const school = await add(showcasePolicies[0].raw),
    company = await add(showcasePolicies[1].raw),
    transfer = await add(port)
  for (const [o, questions] of [
    [
      school,
      [
        '联通政企卡月租多少？',
        '副卡多少钱',
        '办理费多少钱',
        '流量超出怎么收费',
        '套餐外流量多少钱',
        '有多少条短信',
        '电信电话卡月租多少？',
        '联通政企号卡月租多少？',
      ],
    ],
    [
      transfer,
      [
        '国际长途怎么收费？',
        '南京人月租多少？',
        '南京能办吗？',
        '副卡费用多少？',
        '这个价格包含宽带吗？',
        '保号多少钱？',
        '附属卡每月多少钱？',
      ],
    ],
  ] as const)
    for (const question of questions) {
      const a = await send('ask', { id: o.id, question })
      assert.equal(a.known, false, question)
      assert.match(a.answer, /核实/)
      assert.doesNotMatch(a.answer, /49 元|29 元/)
    }
  const proof = await send('ask', { id: company.id, question: '谁能办？' })
  assert.equal(proof.known, true)
  assert.match(proof.answer, /合作单位员工.*在职证明/)
  assert.match(proof.evidence.join(''), /在职证明/)
  const a = await send('ask', {
    id: transfer.id,
    question: '这个套餐的月租多少钱？',
  })
  assert.match(a.answer, /49 元/)
  const b = await add(
    raw + '需首充100元且签约24个月。提前退订需支付违约金300元。',
  )
  assert.match(outlines(b.review.plan)[2][1], /24个月.*300元/)
  assert.match(
    (await send('ask', { id: b.id, question: '提前注销要赔多少钱？' })).answer,
    /300元/,
  )
  assert.match(
    (await send('ask', { id: b.id, question: '合约期多长？' })).answer,
    /24个月/,
  )
})
test('D2 07 · 号卡和电话卡按当前套餐回答，携转同时校验转出和转入方向', async () => {
  const school = await add(raw)
  const transfer = await add(
    '北京联通携号转网到北京移动，办理地区北京，限北京本地网号码，月租49元，每月40GB全国通用流量。',
  )
  for (const question of [
    '电话卡月租多少？',
    '这个号卡月租多少？',
    '联通校园电话卡月租多少？',
  ]) {
    const result = await send('ask', { id: school.id, question })
    assert.equal(result.known, true, question)
    assert.match(result.answer, /29 元\/月/)
  }
  for (const question of [
    '北京联通携转到移动月租多少',
    '从北京联通携号转网至北京移动的电话卡月租多少？',
    '联通用户转入中国移动，号卡月租多少？',
    '北京移动携转套餐月租多少？',
  ]) {
    const result = await send('ask', { id: transfer.id, question })
    assert.equal(result.known, true, question)
    assert.match(result.answer, /49 元\/月/)
    assert.match(result.evidence.join(''), /49元/)
  }
  for (const question of [
    '北京移动携转到联通月租多少',
    '北京电信携转到移动月租多少',
    '北京联通携转到电信月租多少',
    '北京联通携转到移动，电信月租多少',
    '北京联通原电话卡月租多少',
    '联通和移动哪个套餐月租多少？',
    '上海联通携转到移动月租多少',
    '联通携转到移动，副卡多少钱？',
    '北京联通携转到移动，政企卡月租多少',
  ]) {
    const result = await send('ask', { id: transfer.id, question })
    assert.equal(result.known, false, question)
    assert.doesNotMatch(result.answer, /49 元/)
  }
  const named = await add(
    '北京联通携转到北京移动，月租49元，每月40GB全国流量。',
  )
  const price = await send('ask', {
    id: named.id,
    question: '北京联通携转到移动月租多少',
  })
  assert.equal(price.known, true)
  assert.match(price.answer, /49 元\/月/)
  for (const question of [
    '上海联通携转到移动月租多少',
    '北京联通携转到移动能办吗？',
  ]) {
    assert.equal((await send('ask', { id: named.id, question })).known, false)
  }
})
test('D2 09 · 原号码资格、合约、关联费用必须核实，次月优惠单独算首月', async () => {
  const o = await add(
    '北京联通携号转网到北京移动，办理地区北京，限北京本地网号码，月租49元，每月40GB全国通用流量。',
  )
  const p = o.review.plan
  assert.equal(p.carrier, '中国移动')
  assert.equal(p.fromCarrier, '中国联通')
  const full = {
    region: '北京',
    carrier: '中国联通',
    contract: '合约已到期',
    linked: '无其他业务',
    confirmed: true,
  }
  for (const missing of [
    { region: '' },
    { region: '南京' },
    { carrier: '中国电信' },
    { contract: '' },
    { contract: '未知' },
    { linked: '待核实' },
    { confirmed: false },
  ])
    assert.equal(assessSwitch(o, '69', '0', { ...full, ...missing }).cost, null)
  assert.equal(assessSwitch(o, '69', '0', full).cost?.diff, -240)
  assert.equal(assessSwitch(o, '69', '300', full).cost?.diff, 60)
  const stage = { ...p, duration: '次月起6个月', price: '29', after: '69' }
  assert.equal(compareCost(stage, '69', '0'), null)
  assert.equal(
    compareCost({ ...stage, firstMonth: '49' }, '69', '0')?.next,
    568,
  )
})
test('D2 10 · 推广地、办理地、激活地、号码归属地独立判断', async () => {
  const a = await add(raw + '仅限南京办理。')
  const g = goal(a)
  await send('draftPlan', { goal: g }, 422)
  await send('draftPlan', { goal: { ...g, city: '南京市' } })
  const b = await add(port)
  const x = { ...goal(b), group: 1, kind: '携号转网' }
  assert.match(fit(b, x, Date.now()), /归属地/)
  assert.ok(fit(b, { ...x, numberRegion: '南京' }, Date.now()))
  assert.equal(fit(b, { ...x, numberRegion: '北京' }, Date.now()), '')
  assert.ok(
    fit(
      { ...b, activation: '上海' },
      { ...x, numberRegion: '北京' },
      Date.now(),
    ),
  )
  assert.equal(
    fit(
      { ...b, activation: '上海' },
      { ...x, numberRegion: '北京', activationCity: '上海' },
      Date.now(),
    ),
    '',
  )
})
test('D2 11 · 同一旧版只能接续一个版本，重放和并发更新均阻断', async () => {
  const a = await add(raw)
  await send('retire', { id: a.id })
  const v = await Promise.allSettled(
    ['39', '49'].map((n) => send('intake', input(raw.replace('29', n), a.id))),
  )
  const ok = v.filter((x) => x.status === 'fulfilled')
  assert.equal(ok.length, 1)
  const [id] = ok[0].value
  const next = read('offer', id)
  await send('confirm', { id, at: next.at, confirmed: true })
  await send('intake', input(raw, a.id), 422)
  await send('verify', { id: a.id }, 422)
  await send('retire', { id })
  const last = await add(raw, id)
  assert.equal(last.revision, 3)
  await send('intake', input(raw, a.id), 422)
})
test('D2 12 · 拒绝过去计划，换绑重建剩余动作和依据，完成历史不动', async () => {
  const o = await add(raw),
    g = goal(o)
  await send('draftPlan', { goal: { ...g, start: addDay(day(), -4) } }, 422)
  const id = await send('draftPlan', { goal: g })
  const actions = read('job', id).plan!.actions
  actions[1].title = '主推月租29元校园卡'
  actions[1].cost = 20
  await send('launch', { id, main: o.id, actions })
  await send('action', { id, index: 0, done: true, note: '原报价29元已发布' })
  const original = read('job', id).plan!.actions[0]
  await send('retire', { id: o.id })
  const b = await add(raw.replace('29', '49'), o.id)
  await send('rebind', { id, main: b.id })
  const j = read('job', id),
    plan = j.plan!
  assert.deepEqual(plan.actions[0], original)
  assert.equal(plan.actions[1].offer, b.id)
  assert.doesNotMatch(
    JSON.stringify({ ...plan, actions: plan.actions.slice(1) }),
    /29\s*元/,
  )
  assert.match(plan.why, /49 元/)
  assert.deepEqual(j.offerHistory, [o.id, b.id])
})

test('D2 01–05 · 年费和代理结算分别进入客户物料和订单快照，额外费用只引用原句', async () => {
  const annual = await add(
    '中国联通校园卡，年费500元，一次性支付，每月60G全国流量，签约12个月，提前注销违约金100元，代理佣金30天后结算330元。',
  )
  const artwork = await send('create', { id: annual.id, theme: 'campus' })
  for (const copy of artwork.copies) {
    assert.match(copy, /500 元 \/ 一年/)
    assert.match(copy, /签约12个月/)
    assert.match(copy, /违约金100元/)
    assert.doesNotMatch(copy, /330|结算|30天|佣金|500 元\/月/)
  }
  await send('ledger', {
    token: randomUUID(),
    change: { type: '登记', offer: annual.id, date: day(), count: 1 },
  })
  assert.equal(list('order').find((r) => r.offer === annual.id)?.rate, 33000)
  const withFee = await add(raw + '押金50元。')
  const answer = await send('ask', { id: withFee.id, question: '押金多少钱？' })
  assert.equal(answer.known, true)
  assert.equal(answer.answer, '押金50元。')
  for (const suffix of [
    '上游给代理330元',
    '月租29元，活动截止2020年1月1日18点',
    '月租29元，代理佣金330元或430元',
  ]) {
    const [id] = await send(
      'intake',
      input('中国联通校园卡，每月60GB全国流量，' + suffix),
    )
    await send(
      'confirm',
      { id, at: read('offer', id).at, confirmed: true },
      422,
    )
    await send('create', { id, theme: 'campus' }, 422)
  }
})

test('D2 · 旧版误识别暂停取用，保留已确认原记录，正常旧政策继续可用', async () => {
  const a = await add(raw)
  delete a.ruleset
  save('offer', a)
  await send('verify', { id: a.id })
  const faulty = {
    ...a,
    excerpt: '中国联通校园卡，年费500元，一次性支付，每月60GB全国通用流量。',
  }
  save('offer', faulty)
  assert.equal(offerList().find((o) => o.id === a.id)?.status, '需复核')
  await send('verify', { id: a.id }, 422)
  await send('confirm', { id: a.id, at: a.at, confirmed: true }, 422)
  assert.deepEqual(read('offer', a.id), faulty)
  await send('retire', { id: a.id })
  const fresh = await add(faulty.excerpt, a.id)
  assert.equal(fresh.review.plan.unit, '元 / 一年')
})
test('D2 · 旧记录漏掉内部奖励时提示复核，历史约定金额不自动改写', async () => {
  const o = await add(raw + '代理奖励330元。')
  save('offer', { ...o, ruleset: 'D2', commission: '' })
  assert.equal(offerList().find((v) => v.id === o.id)?.status, '需复核')
  await send('verify', { id: o.id }, 422)
  assert.equal(read('offer', o.id).commission, '')
})

test('D2 09–12 · 旧携转任务必须单独补齐原号归属地才能恢复', async () => {
  const o = await add(port)
  assert.equal(
    assessSwitch(o, '69', '0', {
      confirmed: true,
      carrier: '',
      region: '北京',
      contract: '无合约',
      linked: '无',
    }).cost,
    null,
  )
  const g = { ...goal(o), group: 1, kind: '携号转网', numberRegion: '北京' }
  const id = await send('draftPlan', { goal: g })
  await send('launch', {
    id,
    main: o.id,
    actions: read('job', id).plan!.actions,
  })
  const j = read('job', id)
  delete j.goal.numberRegion
  save('job', j)
  await send('action', { id, index: 0, done: true, note: '' }, 422)
  await send(
    'rebind',
    { id, main: o.id, locations: { numberRegion: '南京' } },
    422,
  )
  await send('rebind', { id, main: o.id, locations: { numberRegion: '北京' } })
  const updated = read('job', id)
  assert.deepEqual(updated.plan, j.plan)
  assert.deepEqual(updated.offerHistory, [o.id])
  await send('action', { id, index: 0, done: true, note: '' })
})

test('D2 · 老版本已经确认的本地网、激活条款可直接匹配，不重新定价或改写存档', async () => {
  const o = await add(port + '须在北京激活。')
  delete o.ruleset
  delete o.numberRegion
  delete o.activation
  save('offer', o)
  const shown = offerList().find((t) => t.id === o.id)!
  assert.deepEqual(
    [shown.status, shown.activation, shown.numberRegion],
    ['已确认', '北京', '北京'],
  )
  assert.deepEqual(read('offer', o.id), o)
  await send('verify', { id: o.id })
})

test('D2 06 · 升级前含无依据承诺的旧作品不能继续下载，仍可复用底图', async () => {
  const o = await add(raw)
  const piece = await send('create', { id: o.id, theme: 'campus' })
  const version = await send('saveWork', { id: o.id, version: piece.version })
  const stored = read('artwork', version)
  save('artwork', { ...stored, textModel: 'legacy', title: '校园先用后付' })
  await send('openWork', { id: o.id, version }, 422)
  const next = await send('reuseWork', { id: o.id, version })
  assert.notEqual(next.version, version)
  assert.doesNotMatch(next.title, /先用后付/)
})
