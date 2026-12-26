import { test, after, before } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { POST } from '../app/api/workspace/route'
import { agentTurn } from '../lib/marketing-agent'
import { config } from '../lib/providers'
import type { AgentReply } from '../lib/assistant'
import { save, read, list } from '../lib/storage'
import { phone, port, type Offer } from '../lib/work'
import { day } from '../lib/shared'
import { intake } from '../lib/intake'

const root = process.cwd()
const tmp = mkdtempSync(join(tmpdir(), 'tp-agent-'))
process.chdir(tmp)
process.env.TELEPITCH_DATA_DIR = tmp
for (const k of Object.keys(process.env))
  if (/^(VISION|IMAGE|LLM|DEEPSEEK|MINIMAX|DASHSCOPE)_/.test(k))
    delete process.env[k]
after(() => {
  process.chdir(root)
  rmSync(tmp, { recursive: true, force: true })
})
const local = config({ text: 'local' })
const home = { page: 'home', group: 0, demo: true }
const intro = '北京高校迎新，三个新生群，7 天想卖 20 张校园卡'
const plan = intro + '，预算 300 元'
const data = (message: string, session?: string, context: object = home) => ({
  message,
  session,
  context,
})
async function send(op: string, fields: object, code = 200) {
  const res = await POST(
    new Request('http://localhost/api/workspace', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op, ...fields }),
    }),
  )
  const body = await res.json()
  assert.equal(res.status, code, op + ' ' + body.error)
  if (code === 200) assert.equal(!!body.space, op === 'agentConfirm')
  return body.value
}
const ask = (
  message: string,
  session?: string,
  context?: object,
): Promise<AgentReply> => send('agent', data(message, session, context))
const ref = (r: AgentReply) => ({ token: r.preview!.token, session: r.session })
let campus: Offer[], mobile: Offer
before(async () => {
  for (const raw of [phone, port]) {
    const os = await intake(
      { raw, vendor: '测试渠道不外发', source: '电话转述', demo: true },
      local,
    )
    for (const o of os) {
      assert.deepEqual([...o.review.issues, ...o.review.blocks], [])
      save('offer', { ...o, status: '已确认', confirmed: Date.now() })
    }
    if (raw === phone) campus = os.map((o) => read('offer', o.id))
    else mobile = read('offer', os[0].id)
  }
})

test('E3 · 未说预算也能直接预览，修改后旧凭据失效，确认只创建一次', async () => {
  const a = await ask(intro)
  assert.equal(a.preview?.goal.budget, 0)
  assert.equal(a.preview?.plan.actions.length, 7)
  assert.deepEqual(a.preview?.goal.channels, ['新生群'])
  assert.match(a.answer, /已按默认\s*0\s*预算生成/)
  assert.doesNotMatch(a.answer, /默认.*(?:7\s*天|20\s*单)|朋友圈/)
  const b = await ask('预算300元，优先考虑首次付款压力', a.session)
  assert.equal(b.preview?.goal.budget, 300)
  assert.doesNotMatch(b.answer, /已按默认/)
  assert.notEqual(a.preview?.token, b.preview?.token)
  await send('agentConfirm', ref(a), 422)
  assert.equal(b.preview?.plan.actions.length, 7)
  assert.match(b.preview!.plan.why, /少付 300 元/)
  assert.doesNotMatch(
    JSON.stringify([b.answer, b.steps.map((s) => s.detail)]),
    /330|430元|代理每个/,
  )
  assert.equal(list('job').length, 0)
  const c = await ask('改成3天，目标10单，预算0元', a.session)
  assert.equal(c.preview?.goal.budget, 0)
  assert.equal(c.preview?.goal.target, 10)
  assert.deepEqual(c.preview?.goal.channels, ['新生群'])
  assert.equal(c.preview?.plan.actions.length, 3)
  await send('agentConfirm', ref(b), 422)
  await send('agentConfirm', { ...ref(c), goal: { budget: 42 } }, 422)
  await send('agentConfirm', { ...ref(c), token: randomUUID() }, 422)
  assert.equal(list('job').length, 0)
  const id = await send('agentConfirm', ref(c))
  await send('agentConfirm', ref(c), 422)
  assert.equal(list('job').length, 1)
  const job = read('job', id)
  assert.ok(job.active && job.demo)
  assert.deepEqual(job.goal, c.preview?.goal)
  assert.ok(
    job.plan?.actions.every(
      (a) => a.offer === job.plan?.main && !a.done && !a.cost,
    ),
  )
  const jobPage = { ...home, page: 'execute', job: id }
  assert.match((await ask('任务进度', undefined, jobPage)).answer, /0\/3/)
  await ask('改成7天', undefined, jobPage)
  assert.deepEqual(read('job', id), job)
  assert.equal(list('order').length + list('entry').length, 0)
})

test('E3 · 地区和卡种明确即可策划，注明临时渠道和默认值，后续只调整用户指定项', async () => {
  const before = list('job').length
  const first = await ask('我想在北京推校园卡')
  assert.ok(first.preview, first.answer)
  const { goal, plan } = first.preview
  assert.equal(goal.budget, 0)
  assert.equal(goal.days, 7)
  assert.equal(goal.target, 20)
  assert.deepEqual(goal.channels, ['朋友圈'])
  assert.equal(plan.actions.length, 7)
  assert.ok(plan.actions.every((a) => a.channel === '朋友圈' && !a.cost))
  assert.match(
    first.answer,
    /已按默认\s*0\s*预算\s*\/\s*7\s*天\s*\/\s*目标\s*20\s*单生成/,
  )
  assert.match(first.answer, /如需调整直接告诉我/)
  assert.match(first.answer, /朋友圈/)
  const changed = await ask('改成3天，只用新生群，目标12单', first.session)
  assert.equal(changed.preview?.goal.budget, 0)
  assert.equal(changed.preview?.goal.days, 3)
  assert.equal(changed.preview?.goal.target, 12)
  assert.deepEqual(changed.preview?.goal.channels, ['新生群'])
  assert.match(changed.answer, /已按默认\s*0\s*预算生成/)
  assert.doesNotMatch(changed.answer, /朋友圈|默认.*(?:天|单)/)
  await send('agentConfirm', ref(first), 422)
  const zero = await ask('预算0元', first.session)
  assert.equal(zero.preview?.goal.budget, 0)
  assert.doesNotMatch(zero.answer, /已按默认/)
  await send('agentCancel', ref(zero))
  assert.equal(list('job').length, before)
})

test('E2 · 只追问影响适用性的地区、业务及原号码归属地，补齐就出预览', async () => {
  const area = await ask('我想卖校园卡，在新生群推广，预算0元')
  assert.equal(area.preview, undefined)
  assert.match(area.answer, /推广地区/)
  assert.doesNotMatch(area.answer, /预算|周期|目标|渠道|归属地/)
  const located = await ask('北京', area.session)
  assert.equal(located.preview?.goal.city, '北京')
  assert.deepEqual(located.preview?.goal.channels, ['新生群'])
  assert.match(located.answer, /已按默认\s*7\s*天\s*\/\s*目标\s*20\s*单/)
  assert.doesNotMatch(located.answer, /默认\s*0\s*预算/)

  const kind = await ask('北京想卖电话卡，帮我做个推广方案')
  assert.equal(kind.preview, undefined)
  assert.match(kind.answer, /哪类卡/)
  assert.doesNotMatch(kind.answer, /预算|周期|目标|渠道|推广地区/)
  const selected = await ask('校园卡', kind.session)
  assert.equal(selected.preview?.goal.kind, '校园卡新开')
  assert.equal(selected.preview?.goal.city, '北京')

  const social = { ...home, group: 1 }
  const porting = await ask('帮我在北京做个携转方案', undefined, social)
  assert.equal(porting.preview, undefined)
  assert.match(porting.answer, /原号码归属地/)
  assert.doesNotMatch(porting.answer, /预算|周期|目标|渠道|推广地区|解约费/)
  const ready = await ask('原号码归属地北京', porting.session, social)
  assert.equal(ready.preview?.plan.main, mobile.id)
  assert.equal(ready.preview?.goal.numberRegion, '北京')
  assert.equal(ready.preview?.goal.budget, 0)
  assert.equal(ready.preview?.plan.actions.length, 7)
})
test('E3 · 取消、口头确认、代记账和付费生图均不能执行', async () => {
  const before = list('job').length
  const r = await ask(plan)
  await send('agentCancel', ref(r))
  await send('agentConfirm', ref(r), 422)
  for (const message of [
    '直接确认',
    '帮我记20单',
    '自动出4张图',
    '调整剩余计划',
  ]) {
    const result = await agentTurn(data(message, r.session), {
      ...local,
      online: true,
    })
    assert.equal(result.preview, undefined)
    assert.equal(result.steps[0].name, 'help')
  }
  assert.equal(list('job').length, before)
  assert.equal(
    list('entry').length + list('order').length + list('artwork').length,
    0,
  )
})
test('E3 · 确认时复核所有版本及凭据的时间，备用政策变化也须重算', async (t) => {
  const before = list('job').length
  const b = await ask(plan)
  const alt = campus.find((o) => o.id !== b.preview?.plan.main)!
  save('offer', { ...alt, status: '已替代' })
  await send('agentConfirm', ref(b), 422)
  save('offer', { ...alt, revision: 2 })
  await send('agentConfirm', ref(b), 422)
  save('offer', alt)
  save('offer', {
    ...alt,
    review: {
      ...alt.review,
      plan: { ...alt.review.plan, expiry: Date.now() - 1 },
    },
  })
  await send('agentConfirm', ref(b), 422)
  save('offer', alt)
  t.mock.method(Date, 'now', () => b.preview!.expires + 1)
  await send('agentConfirm', ref(b), 422)
  assert.equal(list('job').length, before)
})
test('E2 · 隔离客群、示例与正式政策，补预算后仍保留运营商条件', async () => {
  const r = await ask(intro.replace('校园卡', '电信校园卡'))
  assert.match((await ask('预算200元', r.session)).answer, /没有匹配/)
  const formal = { ...home, demo: false }
  await send('agent', data('预算300元', r.session, formal), 422)
  await send('agent', data('预算300元', r.session, { ...home, group: 1 }), 422)
  await send(
    'agent',
    data('查政策', undefined, { ...formal, ids: [campus[0].id] }),
    422,
  )
  assert.equal((await ask(plan, undefined, formal)).link, 'library')
  const next = await ask(
    '北京携转，朋友圈和微信群，3天目标10单，预算200元',
    undefined,
    { ...home, group: 1 },
  )
  assert.match(next.answer, /原号码归属地/)
  const other = await ask('号码归属地上海', next.session, { ...home, group: 1 })
  assert.equal(other.preview, undefined)
  assert.match(other.answer, /本地网|归属地/)
})
test('E2 · 条款与对比取自选中政策，携转费用不能猜，账本遵循筛选', async () => {
  const c = { ...home, page: 'sales', group: 1, ids: [mobile.id] }
  const a = await ask('北京联通携转到移动月租多少', undefined, c)
  assert.match(a.answer, /49/)
  assert.match((await ask('携转能省多少钱', undefined, c)).answer, /解约费/)
  const r = await ask('对比这几款政策的首次付款', undefined, {
    ...home,
    page: 'library',
    ids: campus.map((o) => o.id),
  })
  assert.match(r.answer, /少付 300 元/)
  assert.doesNotMatch(r.answer, /佣金|330|430/)
  save('entry', {
    id: randomUUID(),
    demo: true,
    type: '推广支出',
    date: day(),
    vendor: '甲',
    cents: 7654,
    reason: '不外发',
  })
  const scope = { demo: true, from: day(), to: day(), vendor: '甲' }
  const ledger = { ...home, page: 'ledger', scope }
  const prompt = '当前范围有多少有效单和未结佣单？'
  assert.match((await ask(prompt, undefined, ledger)).answer, /76.54/)
  assert.doesNotMatch(
    (
      await ask(prompt, undefined, {
        ...ledger,
        scope: { ...scope, vendor: '乙' },
      })
    ).answer,
    /76.54/,
  )
  await send('agent', data(prompt, undefined, { ...ledger, demo: false }), 422)
})

test('E1 · 在线工具可先查后规划，模型看不到私有数据或写入工具，失败不会静默回退', async (t) => {
  const before = list('job').length
  const cfg = {
    ...local,
    online: true,
    llm: { key: 'test', base: 'https://fake.invalid', model: 'mock' },
  }
  let n = 0
  const tool = (name: string, args = {}) => ({
    tool_calls: [
      {
        id: 'id' + n,
        type: 'function',
        function: { name, arguments: JSON.stringify(args) },
      },
    ],
  })
  const messages = [
    tool('searchPolicies', { inspect: true }),
    tool('generateCampaignPlan'),
    {
      content: JSON.stringify({
        pick: 0,
        approach: ['用群聊沟通'],
        concern: '核实办理人身份',
        titles: ['发布海报', '核实答疑', '讲解办理须知'],
      }),
    },
  ]
  t.mock.method(
    globalThis,
    'fetch',
    async (_: string, opts: { body: string }) => {
      const b = JSON.parse(opts.body)
      assert.doesNotMatch(
        opts.body,
        /330|430|代理每个|不外发|agentConfirm|artRender|draftPlan|rebind|记录支出/,
      )
      if (n === 1) assert.equal(b.messages.at(-1).role, 'tool')
      if (n >= 3) throw Error('fetch failed')
      return Response.json({
        choices: [{ message: messages[n++] }],
        usage: { total_tokens: 10 },
      })
    },
  )
  const a = await agentTurn(data(intro.replace('7 天', '3 天')), cfg)
  assert.equal(a.preview?.goal.days, 3)
  assert.equal(a.preview?.goal.budget, 0)
  assert.match(a.answer, /已按默认\s*0\s*预算生成/)
  assert.match(a.usage!, /30 tokens/)
  assert.equal(n, 3)
  await assert.rejects(agentTurn(data('账本销量'), cfg), /fetch failed/)
  await assert.rejects(
    agentTurn(data('客户138-0000-1234的月租'), cfg),
    /手机号/,
  )
  assert.equal(list('job').length, before)
})

test('E3 · 预览后可追问主推和备选，输入确认不执行，原有效期不延长', async () => {
  const before = list('job').length
  const r = await ask(plan)
  const a = await ask('备选的年费多少？', r.session)
  assert.match(a.answer, /800/)
  const b = await ask('主推的年费多少？', r.session)
  assert.match(b.answer, /500/)
  const c = await ask('确认创建', r.session)
  assert.match(c.answer, /点击/)
  assert.notEqual(c.preview?.token, r.preview?.token)
  assert.equal(c.preview?.expires, r.preview?.expires)
  await send('agentConfirm', ref(r), 422)
  const d = await ask('改成 3 天，预算降为 0 元', r.session)
  assert.equal(d.preview?.goal.budget, 0)
  assert.equal(d.preview?.plan.actions.length, 3)
  await send('agentCancel', ref(d))
  assert.equal(list('job').length, before)
})

test('E2 · 迟到查询无法替代新一轮方案或跨范围使用，过期版本不会继续答疑', async (t) => {
  const first = await ask(intro)
  let finish!: (r: Response) => void
  const waiting = new Promise<Response>((resolve) => {
    finish = resolve
  })
  t.mock.method(globalThis, 'fetch', async () => waiting)
  const online = {
    ...local,
    online: true,
    llm: { key: 'test', base: 'https://fake.invalid', model: 'mock' },
  }
  const late = agentTurn(data('对比政策', first.session), online)
  const newest = await ask('预算0元', first.session)
  finish(
    Response.json({
      choices: [
        {
          message: {
            tool_calls: [
              {
                id: 'q',
                type: 'function',
                function: { name: 'comparePolicies', arguments: '{}' },
              },
            ],
          },
        },
      ],
    }),
  )
  await assert.rejects(late, /更新的问题/)
  await send('agentCancel', ref(newest))
  const c = { ...home, page: 'sales', ids: [campus[0].id] }
  const old = await ask('年费多少', undefined, c)
  assert.match(old.answer, /500/)
  save('offer', { ...campus[0], status: '已替代' })
  try {
    const stopped = await ask('这款年费多少', old.session, c)
    assert.doesNotMatch(stopped.answer, /500/)
    assert.match(stopped.answer, /已替代/)
  } finally {
    save('offer', campus[0])
  }
})
