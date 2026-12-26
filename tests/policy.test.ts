import { test } from 'node:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { parsePolicy } from '../lib/policy'
import { samples, metrics, expired } from '../lib/shared'
import { background, config, polish, analyze } from '../lib/services'
import { personal } from '../lib/qr'
import { POST } from '../app/api/parse/route'
const time = Date.parse('2026-12-23T10:00:00+08:00')
const full = samples[0] + '\n激活后前12个月月租29元，第13个月起恢复39元/月。'
const plan = parsePolicy(full, undefined, time).plan
const run = (s: string) => parsePolicy('中国电信校园卡，' + s, undefined, time)
test('内部条款不外泄，保留首充', async () => {
  const r = parsePolicy(full, undefined, time)
  assert.equal(r.filtered, 2)
  const c = await polish({ ...config(), online: false }, plan)
  assert.doesNotMatch(JSON.stringify([r, c]), /120|佣金|结算/)
  assert.match(c.copy, /首充100元/)
  assert.match(c.copy, /100分钟/)
})
test('补齐之前必须追问，分阶段月租不混淆', () => {
  const r = parsePolicy(samples[0], undefined, time)
  assert.equal(r.issues.length, 1)
  assert.match(r.issues[0], /持续/)
  assert.equal(parsePolicy(full, undefined, time).issues.length, 0)
  assert.deepEqual(
    [plan.price, plan.duration, plan.after],
    ['29', '激活后前12个月', '39'],
  )
  assert.ok(
    run('优惠价月租19元，每月10GB全国通用，前12个月').issues.some((i) =>
      i.includes('恢复'),
    ),
  )
})
test('服务端拒绝未确认或手改的数字', async (t) => {
  // Keep this local-only contract test independent of the developer's active provider and date.
  const root = process.cwd(),
    tmp = mkdtempSync(join(tmpdir(), 'tp-contract-'))
  t.after(() => {
    process.chdir(root)
    rmSync(tmp, { recursive: true, force: true })
  })
  process.chdir(tmp)
  writeFileSync('.env.local', 'LLM_PROVIDER=local\nIMAGE_PRESET=local\n')
  t.mock.method(Date, 'now', () => time)
  const send = (data: unknown) =>
    POST(
      new Request('http://localhost/api/parse', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    )
  const v = await (await send({ text: full })).json()
  assert.ok(v.ticket)
  const req = { action: 'render', plan: v.plan, ticket: v.ticket }
  assert.equal((await send(req)).status, 422)
  assert.equal(
    (await send({ ...req, confirmed: true, plan: { ...v.plan, price: '9' } }))
      .status,
    422,
  )
})
test('返费和夸张承诺分别拦截', () => {
  for (const s of [
    samples[1],
    '无限流量',
    '月返10元',
    '永久19元',
    '终身不限速',
    '校园白嫖',
    '无套路',
    '无坑',
    '开学好礼',
    '放心用',
    '靠店铺补贴',
    '月租39元，月租29元',
  ])
    assert.ok(run(s).blocks.length)
})
test('网络制式 5G 仅过滤自身，同句保留实际 5GB、5 分钟及 5 条短信', () => {
  for (const text of [
    '5G套餐每月5GB全国通用流量',
    '5G网络每月5GB流量',
    '每月5GB通用流量支持5G网络',
    '5G校园卡每月5G通用流量',
    '5G校园每月5GB通用流量',
    '5g网络每月5gb全国流量',
  ]) {
    const r = run('月租29元，' + text)
    assert.deepEqual([...r.issues, ...r.blocks], [], text)
    assert.deepEqual(
      r.plan.benefits.map((b) => [b.n, b.unit]),
      [['5', 'GB']],
      text,
    )
    assert.doesNotMatch(metrics(r.plan), /网络|套餐|校园卡/)
  }
  const r = run('月租29元，5G套餐每月5分钟国内通话5条国内短信')
  assert.deepEqual(
    r.plan.benefits.map((b) => b.unit),
    ['分钟', '条'],
  )
  assert.deepEqual(run('月租29元，每月支持5G网络').plan.benefits, [])
})
test('截止日当天正常，过期后取用和新生成均阻断', () => {
  assert.equal(expired(plan, plan.expiry! - 1), false)
  assert.equal(expired(plan, plan.expiry!), true)
  assert.ok(parsePolicy(full, undefined, plan.expiry!).blocks.length)
  assert.ok(run('月租39元，每月60G通用，办理截至2026-12-22').blocks.length)
  assert.ok(run('月租39元，每月60G通用，月底截止').issues.length)
})
test('P01 P02 地域和定向限制', () => {
  const a = run('月租39元，每月20GB全国通用和90GB北京地区流量')
  assert.deepEqual(
    a.plan.benefits.map((b) => b.label),
    ['全国通用流量', '北京流量'],
  )
  const b = run('月租39元，每月30GB校内专属＋10GB指定应用定向流量')
  assert.match(metrics(b.plan), /校内流量.*指定应用定向流量/)
})
test('P03 P04 P05 包期总价与累计权益', () => {
  const a = run(
    '一次性支付800元包两年，每月60GB、200分钟，两年累计1440GB、4800分钟',
  )
  assert.equal(a.issues.length + a.blocks.length, 0)
  assert.equal(a.plan.unit, '元 / 两年')
  assert.match(metrics(a.plan), /两年累计 1440GB/)
  assert.equal(run('800元包两年，两年累计1440GB').issues.length, 1)
  assert.ok(run('800元包两年，每月32元，每月60GB全国流量').blocks.length)
  assert.ok(
    run('一次性支付800元包两年，每月60GB，两年累计1400GB').blocks.length,
  )
})
test('Q03 拒绝一般链接、群码、收款和相似域名', () => {
  for (const link of [
    'https://example.com',
    'https://weixin.qq.com/g/token',
    'wxp://token',
    'https://u.wechat.com.fake.com/abcdefghi12345',
    'https://u.wechat.com/abcdef0123456?go=1',
  ])
    assert.equal(personal(link), false)
})
test('接口失败或证据编造不能回退示例，生图未配置可降级', async () => {
  const cfg = {
    ...config(),
    online: true,
    llm: { base: '', key: '', model: '' },
    image: { base: '', key: '', model: '' },
  }
  await assert.rejects(analyze(cfg, full))
  await assert.rejects(polish(cfg, plan))
  assert.throws(() =>
    parsePolicy(full, {
      fields: ['99G'],
      internal: [],
      missing: [],
      conflicts: [],
    }),
  )
  assert.equal(await background(cfg), '')
})
