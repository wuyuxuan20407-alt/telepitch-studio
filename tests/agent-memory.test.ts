import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { POST } from '../app/api/workspace/route'
import type { AgentReply } from '../lib/assistant'
import { day } from '../lib/shared'
import { list, read } from '../lib/storage'
import type { Piece } from '../lib/studio'
import { phone, type Space } from '../lib/work'

const root = process.cwd()
const temp = mkdtempSync(join(tmpdir(), 'tp-agent-memory-'))
process.chdir(temp)
for (const key of Object.keys(process.env))
  if (/^(VISION|IMAGE|LLM|DEEPSEEK|MINIMAX|DASHSCOPE)_/.test(key))
    delete process.env[key]
Object.assign(process.env, {
  TELEPITCH_DATA_DIR: temp,
  LLM_PROVIDER: 'local',
  VISION_PROVIDER: 'local',
  IMAGE_PROVIDER: 'local',
})
const original = globalThis.fetch
let requests = 0
globalThis.fetch = async () => {
  requests++
  throw Error('复盘用例禁止外部请求')
}
after(() => {
  globalThis.fetch = original
  process.chdir(root)
  rmSync(temp, { recursive: true, force: true })
  assert.equal(requests, 0)
})

async function call<T = unknown>(
  op: string,
  data: object,
  status = 200,
): Promise<{ value: T; space?: Space }> {
  const r = await POST(
    new Request('http://localhost/api/workspace', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op, ...data }),
    }),
  )
  const body = await r.json()
  assert.equal(r.status, status, op + ' ' + body.error)
  return body
}
const home = { page: 'home', group: 0, demo: true }
let ids: string[]
before(async () => {
  ids = (
    await call<string[]>('intake', {
      raw: phone,
      source: '电话转述',
      vendor: '渠道甲',
      demo: true,
    })
  ).value
  for (const id of ids)
    await call('confirm', { id, at: read('offer', id).at, confirmed: true })
})
async function launch() {
  const { value: plan } = await call<AgentReply>('agent', {
    message: '北京高校迎新，三个新生群，7 天想卖 20 张校园卡，预算 300 元',
    context: { ...home, ids },
  })
  assert.ok(plan.preview, plan.answer)
  return (
    await call<string>('agentConfirm', {
      session: plan.session,
      token: plan.preview.token,
    })
  ).value
}
const context = (job: string) => ({ ...home, page: 'execute', job })
const ask = (job: string, message: string, session?: string) =>
  call<AgentReply>('agent', { context: context(job), message, session })
const feedback = '大家担心提前注销，调整剩余计划'
async function review(job: string, message = '复盘这个任务') {
  const { value: reply, space } = await ask(job, message)
  const report = reply.review
  assert.ok(report, reply.answer)
  assert.equal(report.job, job)
  if (report.pending)
    assert.ok(
      space?.revisions?.some(
        (r) =>
          r.id === report.pending && r.job === job && r.status === '待确认',
      ),
      '待确认建议应随工作区返回',
    )
  return { report, session: reply.session }
}
const ledger = (change: object) =>
  call('ledger', { token: randomUUID(), change })
const spend = (job: string) =>
  ledger({
    type: '推广支出',
    date: day(),
    demo: true,
    job,
    amount: 24.5,
    reason: '活动投入',
  })
const book = () => ({ orders: list('order'), entries: list('entry') })
const revisions = (job: string) => list('revision').filter((r) => r.job === job)
const complete = (job: string) =>
  call('action', {
    id: job,
    index: 0,
    done: true,
    note: '已发新生群，大家担心网络覆盖',
  })

test('任务复盘只读，同一政策的其他任务不共享手动账目、动作与建议', async () => {
  const job = await launch(),
    other = await launch()
  await complete(job)
  const originalJob = read('job', job)
  const offer = originalJob.plan!.main
  assert.equal(read('job', other).plan!.main, offer)
  await ledger({ type: '登记', date: day(), demo: true, count: 2, offer, job })
  const row = list('order').find((o) => o.job === job)!
  await ledger({ type: '核验', ids: [row.id], status: '有效' })
  await spend(job)
  const index = originalJob.plan!.actions.findIndex((a) => a.asset === '素材')
  assert.ok(index >= 0)
  const { value: piece } = await call<Piece>('create', {
    id: offer,
    job,
    index,
    theme: 'campus',
    models: { text: 'local', vision: 'local', image: 'local' },
  })
  assert.equal((await review(job)).report.artworks, 0)
  await call('saveWork', { id: offer, version: piece.version })
  const prior = book()
  const { report } = await review(job)
  assert.equal(report.total, 7)
  assert.equal(report.target, 20)
  assert.equal(report.done, 1)
  assert.equal(report.reported, 2)
  assert.equal(report.valid, 1)
  assert.equal(report.budget, 30000)
  assert.equal(report.spent, 2450)
  assert.equal(report.remaining, 27550)
  assert.equal(report.artworks, 1)
  assert.deepEqual(report.history, [])
  assert.equal(report.pending, undefined)
  assert.equal(report.notes.length, 1)
  const { date, channel } = originalJob.plan!.actions[0]
  assert.deepEqual(report.notes[0], { date, channel, topic: '网络' })
  assert.equal(revisions(job).length, 0)
  assert.ok((await review(job, feedback)).report.pending)
  const isolated = (await review(other)).report
  assert.equal(isolated.done, 0)
  assert.equal(isolated.reported, 0)
  assert.equal(isolated.valid, 0)
  assert.equal(isolated.spent, 0)
  assert.equal(isolated.artworks, 0)
  assert.equal(isolated.pending, undefined)
  assert.deepEqual(isolated.notes, [])
  assert.deepEqual(isolated.history, [])
  assert.deepEqual(read('job', job), originalJob)
  assert.deepEqual(book(), prior)
})

test('建议跨会话可见且不重复创建，口头确认无效，应用只修改未完成动作', async () => {
  const job = await launch()
  await complete(job)
  const originalJob = read('job', job),
    prior = book()
  const first = await review(job, feedback)
  const id = first.report.pending
  assert.ok(id)
  const suggestion = read('revision', id)
  assert.match(suggestion.reason, /注销/)
  const next = await review(job)
  assert.notEqual(next.session, first.session)
  assert.equal(next.report.pending, id)
  assert.equal((await review(job, feedback)).report.pending, id)
  await ask(job, '确认，就按这个改', first.session)
  assert.deepEqual(revisions(job), [suggestion])
  assert.deepEqual(read('job', job), originalJob)
  await call('decide', { id, accept: true })
  const now = read('job', job).plan!.actions
  assert.deepEqual(now[0], originalJob.plan!.actions[0])
  assert.notDeepEqual(now.slice(1), originalJob.plan!.actions.slice(1))
  assert.deepEqual(now, suggestion.after)
  const { report } = await review(job)
  assert.equal(report.pending, undefined)
  assert.ok(
    report.history.some(
      (r) => r.status === '已应用' && r.topic.includes('注销'),
    ),
  )
  assert.deepEqual(book(), prior)
})

test('放弃后不改计划，新的会话能根据该任务上次反馈提议', async () => {
  const job = await launch()
  const before = read('job', job)
  const { report } = await review(job, feedback)
  assert.ok(report.pending)
  await call('decide', { id: report.pending, accept: false })
  const past = (await review(job)).report
  assert.equal(past.pending, undefined)
  assert.ok(
    past.history.some((r) => r.status === '已放弃' && r.topic.includes('注销')),
  )
  const next = (await review(job, '根据上次反馈调整剩余计划')).report
  assert.ok(next.pending)
  assert.notEqual(next.pending, report.pending)
  assert.match(read('revision', next.pending).reason, /注销/)
  assert.deepEqual(read('job', job), before)
})

test('含客户个人信息的反馈被拒绝，不进入复盘记录', async () => {
  const job = await launch()
  for (const text of [
    '客户 138-0000-1234',
    '微信号 abc_123456',
    '身份证号 110101199003078771',
  ])
    await call(
      'agent',
      { context: context(job), message: text + ' 担心提前注销，调整剩余计划' },
      422,
    )
  assert.deepEqual(revisions(job), [])
  const { report } = await review(job)
  assert.deepEqual(report.history, [])
  assert.deepEqual(report.notes, [])
})

for (const [subject, change] of [
  ['动作', complete],
  ['推广支出', spend],
] as const)
  test('提议后' + subject + '变化，拒绝套用旧建议', async () => {
    const job = await launch()
    const { report } = await review(job, feedback)
    assert.ok(report.pending)
    await change(job)
    const snapshot = read('job', job),
      prior = book()
    await call('decide', { id: report.pending, accept: true }, 422)
    assert.deepEqual(read('job', job), snapshot)
    assert.deepEqual(book(), prior)
    assert.equal(read('revision', report.pending).status, '待确认')
  })

test('E5 · 只看反馈不改计划，引用动作备注后可提议，任务全完成后禁止新调整', async () => {
  const job = await launch()
  await complete(job)
  const r = (await review(job, '先复盘，不要调整剩余计划')).report
  assert.equal(r.pending, undefined)
  const proposal = (await review(job, '根据上次反馈调整剩余计划')).report
  assert.ok(proposal.pending)
  assert.equal(read('revision', proposal.pending).topic, '网络')
  await call('decide', { id: proposal.pending, accept: false })
  for (let index = 1; index < r.total; index++)
    await call('action', { id: job, index, done: true, note: '' })
  assert.equal((await review(job, feedback)).report.pending, undefined)
  assert.equal(revisions(job).length, 1)
})
test('E5 · 模拟在线助手越权或迟到不写建议，历史备注不进模型', async (t) => {
  const job = await launch()
  await complete(job)
  const { agentTurn } = await import('../lib/marketing-agent')
  const { config } = await import('../lib/providers')
  const cfg = {
    ...config({ text: 'local' }),
    online: true,
    llm: { base: 'https://text.invalid/v1', model: 'mock-text', key: 'dummy' },
  }
  const { session } = await review(job)
  const payloads: string[] = []
  let supersede = false
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(new URL(url).hostname, 'text.invalid')
    const payload = String(init.body)
    payloads.push(payload)
    const tool = JSON.parse(payload).tools
    if (!tool && supersede) await ask(job, '复盘这个任务', session)
    const message = tool
      ? {
          tool_calls: [
            {
              id: '1',
              type: 'function',
              function: { name: 'proposeAdjustment', arguments: '{}' },
            },
          ],
        }
      : { content: JSON.stringify({ topic: '注销' }) }
    return Response.json({ choices: [{ message }] })
  })
  const invoke = (message: string) =>
    agentTurn({ context: context(job), message, session }, cfg)
  await assert.rejects(invoke('复盘任务'), /未授权/)
  assert.doesNotMatch(payloads[0], /"name":"proposeAdjustment"/)
  supersede = true
  await assert.rejects(invoke(feedback), /更新的问题/)
  assert.equal(revisions(job).length, 0)
  supersede = false
  const result = await invoke(feedback)
  assert.ok(result.review?.pending)
  assert.equal(revisions(job).length, 1)
  assert.doesNotMatch(
    payloads.join(''),
    /已发新生群|网络覆盖|330|430|渠道甲|代理每个|orderVersion/,
  )
  assert.equal(revisions(job)[0].feedback.includes(feedback), false)
})
