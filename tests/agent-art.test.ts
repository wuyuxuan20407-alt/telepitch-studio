import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { POST } from '../app/api/workspace/route'
import { phone } from '../lib/work'
import { discardStage, list, read, stage, staged } from '../lib/storage'
import type { AssistantBoard } from '../lib/art-gate'
import type { AgentReply } from '../lib/assistant'
import type { CreativeDraft, Piece } from '../lib/studio'

const root = process.cwd()
const temp = mkdtempSync(join(tmpdir(), 'tp-agent-art-'))
process.chdir(temp)
for (const key of Object.keys(process.env))
  if (/^(VISION|IMAGE|LLM|DEEPSEEK|MINIMAX|DASHSCOPE)_/.test(key))
    delete process.env[key]
Object.assign(process.env, {
  TELEPITCH_DATA_DIR: temp,
  LLM_PROVIDER: 'local',
  VISION_PROVIDER: 'local',
  IMAGE_PRESET: 'custom',
  IMAGE_PROVIDER: 'openai',
  IMAGE_BASE_URL: 'https://image.invalid/v1',
  IMAGE_API_KEY: 'dummy',
  IMAGE_MODEL: 'mock-art',
})
const requests: string[] = []
const original = globalThis.fetch
globalThis.fetch = async (url, init) => {
  assert.equal(new URL(String(url)).hostname, 'image.invalid')
  requests.push(JSON.parse(String(init?.body)).prompt)
  if (requests.length === 2) return new Response(null, { status: 503 })
  const bytes = await sharp({
    create: { width: 180, height: 320, channels: 3, background: '#197092' },
  })
    .png()
    .toBuffer()
  return Response.json({ data: [{ b64_json: bytes.toString('base64') }] })
}
after(() => {
  globalThis.fetch = original
  process.chdir(root)
  rmSync(temp, { recursive: true, force: true })
})
async function call<T = unknown>(
  op: string,
  data: object,
  status = 200,
): Promise<T> {
  const r = await POST(
    new Request('http://localhost/api/workspace', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op, ...data }),
    }),
  )
  const body = await r.json()
  assert.equal(r.status, status, op + ' ' + body.error)
  return body.value
}
const home = { page: 'home', group: 0, demo: true }
async function setup() {
  const ids = await call<string[]>('intake', {
    raw: phone,
    source: '电话转述',
    vendor: '渠道甲',
    demo: true,
  })
  for (const id of ids)
    await call('confirm', { id, at: read('offer', id).at, confirmed: true })
  const plan = await call<AgentReply>('agent', {
    message: '北京高校迎新，三个新生群，7 天想卖 20 张校园卡',
    context: { ...home, ids },
  })
  const job = await call<string>('agentConfirm', {
    session: plan.session,
    token: plan.preview!.token,
  })
  const context = { ...home, page: 'execute', job }
  const id = plan.preview!.plan.main
  const reply = await call<AgentReply>('agent', {
    message: '准备手绘海报和文案，背景用蓝天与校园操场',
    context,
  })
  const draft = reply.creative!
  assert.ok(draft, reply.answer)
  const ref = { id, board: draft.board.id }
  const confirm = {
    ...ref,
    slots: [0, 1, 2, 3],
    model: 'mock-art',
    confirmed: true,
  }
  return { ids, context, draft, ref, confirm }
}
test('E4 · 任务渠道与公开文案复用，模拟四图逐槽授权，失败需另确认，只保存选择的作品', async () => {
  const { ids, context, draft, ref, confirm } = await setup()
  assert.equal(draft.job, context.job)
  assert.equal(draft.channel, '新生群')
  assert.equal(draft.format, '微信群')
  assert.equal(draft.theme, 'campus')
  assert.equal(draft.brief.style, '手绘插画')
  assert.equal(draft.board.directions.length, 4)
  assert.match(draft.copy, /500 元/)
  assert.doesNotMatch(draft.copy, /渠道甲|佣金|330|430/)
  assert.deepEqual(await call<CreativeDraft>('creativeDraft', ref), draft)
  const other = ids.find((k) => k !== ref.id)!
  await call('creativeDraft', { ...ref, id: other }, 422)
  for (const extra of [
    { confirmed: false },
    { model: 'other' },
    { slots: [0, 1] },
    { slots: [0] },
    { id: other },
  ])
    await call('authorizeArt', { ...confirm, ...extra }, 422)
  await call('artRender', { ...ref, slot: 0 }, 422)
  const template = {
    ...ref,
    theme: draft.theme,
    job: context.job,
    index: draft.index,
    channel: draft.format,
  }
  await call('create', template, 422)
  const local = { text: 'local', vision: 'local', image: 'local' }
  await call(
    'create',
    { ...template, models: local, job: undefined, index: undefined },
    422,
  )
  const preset = await call<Piece>('create', { ...template, models: local })
  assert.equal(preset.imageModel, '本地预设')
  assert.equal(preset.task, context.job)
  const ticket = await call<string>('authorizeArt', confirm)
  assert.ok((await call<CreativeDraft>('creativeDraft', ref)).batchIssued)
  await call('authorizeArt', confirm, 422)
  await call('artRender', { ...ref, slot: 0, ticket: 'wrong' }, 422)
  process.env.IMAGE_MODEL = 'changed'
  await call('artRender', { ...ref, slot: 0, ticket }, 422)
  process.env.IMAGE_MODEL = 'mock-art'
  assert.equal(requests.length, 0)
  const pieces: Piece[] = []
  for (const slot of [0, 1, 2, 3]) {
    const render = { ...ref, slot, ticket }
    const piece = await call<Piece>('artRender', render, slot === 1 ? 422 : 200)
    if (slot !== 1) pieces.push(piece)
    await call('artRender', render, 422)
  }
  assert.equal(requests.length, 4)
  assert.equal(new Set(requests).size, 4)
  assert.doesNotMatch(requests.join(''), /500|330|430|佣金|渠道甲/)
  assert.ok(requests.every((t) => t.includes('蓝天与校园操场')))
  assert.equal(list('artwork').length, 0)
  await call('authorizeArt', confirm, 422)
  const retry = await call<string>('authorizeArt', { ...confirm, slots: [1] })
  await call('artRender', { ...ref, slot: 0, ticket: retry }, 422)
  await call('artRender', { ...ref, slot: 1, ticket: retry })
  assert.equal(requests.length, 5)
  const version = pieces[1].version
  await call('saveWork', { ...ref, version, approved: true })
  const work = await call<Piece>('openWork', { id: ref.id, version })
  assert.equal(work.task, context.job)
  assert.equal(work.index, draft.index)
  assert.equal(work.channel, draft.format)
  assert.equal(list('artwork').length, 1)
  assert.equal(list('entry').length + list('order').length, 0)
})
test('E4 · 历史简报中任一张手势冲突时整组不发放付费授权', async () => {
  const { ref, confirm } = await setup()
  const key = 'board:' + ref.board
  const board = staged<AssistantBoard>(key)
  board.directions[3].scene = '女生站在跑道边，双手比心向朋友挥手。'
  discardStage(key)
  stage(key, board)
  const before = requests.length
  await call('authorizeArt', confirm, 422)
  const after = staged<AssistantBoard>(key)
  assert.deepEqual(after.approval.grants, {})
  assert.ok(!after.approval.batchIssued)
  assert.equal(requests.length, before)
})
test('E4 · 没有「背景用」也保留指定地点和人物，旧简报换地点时整组不能扣费', async () => {
  const { context, ref, confirm } = await setup()
  const before = requests.length
  for (const [message, terms] of [
    ['想要一张蓝天与校园操场的手绘海报', ['蓝天', '校园操场']],
    ['做张海报，一名新生拖着行李箱走向宿舍', ['新生', '行李箱', '宿舍']],
    ['做一张海报，一名上班族走进写字楼', ['上班族', '写字楼']],
  ] as const) {
    const r = await call<AgentReply>('agent', { message, context })
    assert.ok(r.creative, r.answer)
    for (const dir of r.creative.board.directions) {
      for (const term of terms) assert.ok(dir.scene.includes(term), term)
      assert.doesNotMatch(dir.scene, /图书馆|新生群|想要一张|做张海报/)
      if (message.includes('一名')) assert.doesNotMatch(dir.scene, /空镜/)
    }
  }
  const key = 'board:' + ref.board
  const board = staged<AssistantBoard>(key)
  board.directions[2].scene = '大学校园图书馆旁的小径'
  discardStage(key)
  stage(key, board)
  await call('authorizeArt', confirm, 422)
  assert.deepEqual(staged<AssistantBoard>(key).approval.grants, {})
  assert.equal(requests.length, before)
})
test('E4 · 禁止跨动作、已完成和过期简报，拦截内部条款和错选政策', async (t) => {
  const { context, draft, ref, confirm, ids } = await setup()
  const before = requests.length
  for (const message of [
    '把代理奖励330元写上海报',
    '写无套路的文案',
    '做一张小红书海报',
  ]) {
    const result = await call<AgentReply>('agent', { context, message })
    assert.equal(result.creative, undefined)
  }
  const unclear = await call<AgentReply>('agent', {
    context: { ...home, ids },
    message: '生成海报',
  })
  assert.equal(unclear.creative, undefined)
  const ticket = await call<string>('authorizeArt', confirm)
  await call('action', {
    id: context.job,
    index: draft.index,
    done: true,
    note: '已完成',
  })
  await call('creativeDraft', ref, 422)
  await call('artRender', { ...ref, slot: 0, ticket }, 422)
  const selected = { ...home, page: 'studio', ids: [ref.id] }
  const r = await call<AgentReply>('agent', {
    context: selected,
    message: '为当前政策准备科技活力海报和小红书文案',
  })
  assert.equal(r.creative?.theme, 'tech')
  assert.equal(r.creative?.format, '小红书')
  const approve = { ...confirm, board: r.creative!.board.id }
  const key = await call<string>('authorizeArt', approve)
  const time = Date.now()
  const clock = t.mock.method(Date, 'now', () => time + 301_000)
  await call('artRender', { ...approve, ticket: key, slot: 3 }, 422)
  clock.mock.mockImplementation(() => time + 901_000)
  await call('creativeDraft', approve, 422)
  await call('authorizeArt', { ...approve, slots: [0] }, 422)
  assert.equal(requests.length, before)
})

test('E4 · 模拟在线助手只分派文本策划，不转发渠道隐私，策划失败不补假结果', async (t) => {
  const { context } = await setup()
  const { agentTurn } = await import('../lib/marketing-agent')
  const { config } = await import('../lib/providers')
  const cfg = {
    ...config({ text: 'local' }),
    online: true,
    llm: { base: 'https://text.invalid/v1', model: 'fake-text', key: 'dummy' },
  }
  const calls: string[] = []
  const directions = [
    '校园晨光中的小径',
    '树林间的图书馆',
    '阳光下的田径场',
    '教室门前的大树',
  ].map((scene) => ({
    scene,
    accent: '#1671B4',
    title: '相约校园',
    sub: '和同学相约校园',
    intro: '想了解详情，欢迎私聊。',
  }))
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(new URL(url).hostname, 'text.invalid')
    const body = String(init.body)
    calls.push(body)
    const message = JSON.parse(body).tools
      ? {
          tool_calls: [
            {
              id: '1',
              type: 'function',
              function: { name: 'prepareCreative', arguments: '{}' },
            },
          ],
        }
      : { content: JSON.stringify({ directions }) }
    return Response.json({
      choices: [{ message }],
      usage: { total_tokens: 11 },
    })
  })
  const input = { context, message: '来四张手绘校园海报，背景为迎新季的梧桐树' }
  const reply = await agentTurn(input, cfg)
  assert.equal(calls.length, 2)
  assert.equal(reply.creative?.board.directions.length, 4)
  for (const d of reply.creative!.board.directions)
    assert.match(d.scene, /迎新季.*梧桐树/)
  assert.match(reply.creative!.copy, /500 元/)
  assert.match(reply.usage!, /22 tokens/)
  assert.doesNotMatch(
    calls.join(''),
    /330|430|渠道甲|代理每个|artRender|authorizeArt|saveWork|500 元/,
  )
  directions.pop()
  await assert.rejects(agentTurn(input, cfg), /四个格式完整/)
  assert.equal(calls.length, 4)
})
