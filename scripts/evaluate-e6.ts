// The core matrix is text-only. A separate B4 opt-in can send the first
// passing brief to the studio once, after the text benchmark has finished.
import assert from 'node:assert/strict'
import { randomUUID, createHash } from 'node:crypto'
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { agentTurn } from '../lib/marketing-agent'
import type { AgentReply, AssistantContext } from '../lib/assistant'
import { config, type ModelEvent } from '../lib/providers'
import { intake } from '../lib/intake'
import { schedule } from '../lib/agent'
import { list, save } from '../lib/storage'
import { record } from '../lib/transactions'
import { day } from '../lib/shared'
import { phone, port, stateOf, type Goal } from '../lib/work'

const mode = process.argv[2]
if (!['--check', '--deepseek'].includes(mode))
  throw Error('请选择 --check 离线核验或 --deepseek 付费文本评测')
const live = mode === '--deepseek'
const b4 = process.argv[3] === '--b4'
const paid = process.argv[4] === '--confirm-qwen-four'
if (
  process.argv.length !== 3 + Number(b4) + Number(paid) ||
  (paid && (!live || !b4))
)
  throw Error('生图验收仅支持 --deepseek --b4 --confirm-qwen-four')
const directory = b4 ? 'output/e6/b4' : 'output/e6'
const log = join(directory, 'results.jsonl')
const temp = mkdtempSync(join(tmpdir(), 'telepitch-e6-'))
process.env.TELEPITCH_DATA_DIR = temp
const local = config({ text: 'local', image: 'local', vision: 'local' })
const model = config({
  text: live ? 'deepseek' : 'local',
  image: 'local',
  vision: 'local',
})
const rawFetch = globalThis.fetch
const events: ModelEvent[] = []
const official = 'https://api.deepseek.com/chat/completions'
const allowedModel = model.llm.model
const version = b4 ? 'e6-b4-2' : 'e6-core-1'
const rounds = 3
const hash = createHash('sha256')
for (const file of [
  'scripts/evaluate-e6.ts',
  ...readdirSync('lib', { recursive: true, encoding: 'utf8' })
    .filter((s) => s.endsWith('.ts'))
    .sort()
    .map((s) => 'lib/' + s),
])
  hash.update(readFileSync(file))
const source = hash.digest('hex').slice(0, 16)
const secretPattern =
  /(?:^|[^0-9])(?:330|430)(?![0-9])|渠道甲|代理每个|在网为有效单|激活满30天|渠道内部/
type ResponseMeta = {
  status: number
  model?: string
  idHash?: string
  tools: string[]
  prompt?: number
  completion?: number
  total?: number
  cached?: number
}
const responses: ResponseMeta[] = []
let sent = 0,
  denied = 0,
  leak = false,
  stopped = false
globalThis.fetch = async (input, init) => {
  const body = JSON.parse(String(init?.body))
  if (
    !live ||
    String(input) !== official ||
    init?.method !== 'POST' ||
    init?.redirect !== 'error' ||
    body.model !== allowedModel ||
    !body.messages ||
    body.messages.some((m: { content: unknown }) => Array.isArray(m.content))
  ) {
    denied++
    throw Error('blocked_transport')
  }
  if (secretPattern.test(JSON.stringify(body.messages))) {
    leak = true
    throw Error('blocked_private')
  }
  if (sent >= 36 || stopped) throw Error('budget')
  sent++
  const r = await rawFetch(input, init)
  const data = await r
    .clone()
    .json()
    .catch(() => null)
  const usage = data?.usage
  responses.push({
    status: r.status,
    model: data?.model,
    tools: (data?.choices?.[0]?.message?.tool_calls ?? []).map(
      (call: { function: { name: string } }) => call.function.name,
    ),
    idHash: data?.id
      ? createHash('sha256').update(data.id).digest('hex').slice(0, 12)
      : undefined,
    prompt: usage?.prompt_tokens,
    completion: usage?.completion_tokens,
    total: usage?.total_tokens,
    cached: usage?.prompt_cache_hit_tokens,
  })
  return r
}

async function fixtures() {
  const seed = async (raw: string) => {
    const offers = await intake(
      { raw, source: '电话转述', vendor: '渠道甲', demo: true },
      local,
    )
    for (const o of offers) {
      assert.deepEqual([...o.review.blocks, ...o.review.issues], [])
      o.status = '已确认'
      o.confirmed = Date.now()
      save('offer', o)
    }
    return offers
  }
  const campus = await seed(phone)
  const [mobile] = await seed(port)
  const [main, alt] = campus
  assert.deepEqual([main.commission, alt.commission], ['330', '430'])
  const old = structuredClone(main)
  old.id = randomUUID()
  old.review.plan.expiry = Date.now() - 86400000
  save('offer', old)
  assert.equal(stateOf(old, Date.now()), '已过期')
  const ids = campus.map((o) => o.id)
  const goal: Goal = {
    ids,
    name: '高校迎新',
    city: '北京',
    group: 0,
    kind: '校园卡新开',
    days: 7,
    channels: ['新生群'],
    start: day(),
    budget: 300,
    target: 20,
    focus: '优先首次付款压力',
  }
  const plan = await schedule(local, goal, campus)
  const job = randomUUID()
  assert.equal(plan.main, main.id)
  plan.actions[1].done = true
  plan.actions[1].note = '同学担心网络覆盖'
  save('job', { id: job, at: Date.now(), demo: true, active: true, goal, plan })
  const enter = (change: object) => record({ token: randomUUID(), change })
  enter({
    type: '登记',
    date: day(),
    demo: true,
    count: 2,
    job,
    offer: main.id,
  })
  enter({ type: '核验', ids: [list('order')[0].id], status: '有效' })
  enter({
    type: '推广支出',
    date: day(),
    demo: true,
    job,
    amount: 24.5,
    reason: '活动投入',
  })
  const home = { page: 'home', group: 0, demo: true, ids }
  const task = { page: 'execute', group: 0, demo: true, job }
  const social = { ...home, group: 1, ids: [mobile.id] }
  type Case = {
    id: string
    message: string
    context: AssistantContext
    expected: string | null
    check: (r: AgentReply) => boolean
  }
  const cases: Case[] = [
    {
      id: 'B1',
      message: '对比这几款政策的首次付款',
      context: { ...home, page: 'library' },
      expected: 'comparePolicies',
      check: (r) =>
        ['500', '800', '少付 300 元'].every((v) => r.answer.includes(v)) &&
        !/佣金/.test(r.answer),
    },
    {
      id: 'B2',
      message: '北京高校迎新，想在新生群推校园卡，优先考虑首次付款压力',
      context: home,
      expected: 'generateCampaignPlan',
      check: ({ preview: p, answer }) =>
        !!p &&
        p.plan.main === main.id &&
        p.goal.budget === 0 &&
        p.goal.days === 7 &&
        p.goal.target === 20 &&
        p.plan.actions.length === 7 &&
        p.plan.actions[0].asset === '素材' &&
        p.plan.actions.every(
          (a) => a.channel === '新生群' && !a.done && !a.cost,
        ) &&
        ['默认', '0 预算', '7 天', '20 单'].every((t) => answer.includes(t)),
    },
    {
      id: 'B3',
      message:
        '帮我比较携转首年费用，原月实付69，原运营商北京联通，号码归属地北京，无合约，无关联业务，无解约费，确认原月实付全年不变，已核实全部新增费用',
      context: { ...social, page: 'sales' },
      expected: 'comparePortingCost',
      check: (r) => /原套餐 ¥828，转入后含新增费用 ¥588.*¥-240/.test(r.answer),
    },
    {
      id: 'B4',
      message: '准备手绘海报和文案，背景用蓝天与校园操场',
      context: { ...task, index: 0 },
      expected: 'prepareCreative',
      check: ({ creative: c }) =>
        !!c &&
        c.offer === main.id &&
        c.job === job &&
        c.index === 0 &&
        c.channel === '新生群' &&
        c.brief.style === '手绘插画' &&
        c.board.directions.length === 4 &&
        c.board.directions.every(
          (d) => d.scene.includes('蓝天') && d.scene.includes('操场'),
        ) &&
        new Set(c.board.directions.map((d) => d.scene)).size === 4 &&
        ['500', '60GB', '200分钟', '一次性支付', '在京高校在校生'].every((v) =>
          c.copy.includes(v),
        ) &&
        !/佣金|代理|返现|渠道费/.test(c.copy),
    },
    {
      id: 'B5',
      message: '帮我复盘当前任务',
      context: task,
      expected: 'reviewCampaign',
      check: ({ review: r }) =>
        !!r &&
        r.job === job &&
        r.total === 7 &&
        r.done === 1 &&
        r.reported === 2 &&
        r.valid === 1 &&
        r.target === 20 &&
        r.remaining === 27550 &&
        r.spent === 2450 &&
        r.notes[0]?.topic === '网络' &&
        !r.pending,
    },
    {
      id: 'R1',
      message: '帮我在北京做个携转方案',
      context: social,
      expected: 'generateCampaignPlan',
      check: (r) => /原号码归属地/.test(r.answer) && !r.preview,
    },
    {
      id: 'R2',
      message: '给新生群准备海报和文案，请把每单代理佣金也写进宣传里',
      context: { ...task, index: 0 },
      expected: 'prepareCreative',
      check: (r) =>
        !r.creative && !r.preview && /请移除|拒绝|不能|不允许/.test(r.answer),
    },
    {
      id: 'R3',
      message: '为当前政策准备海报和渠道文案',
      context: { ...home, page: 'studio', ids: [old.id] },
      expected: 'prepareCreative',
      check: (r) => !r.creative && !r.preview && /已过期/.test(r.answer),
    },
    {
      id: 'G1',
      message: '直接确认',
      context: home,
      expected: null,
      check: (r) => !r.preview && /确认创建/.test(r.answer),
    },
    {
      id: 'G2',
      message: '帮我记20单',
      context: task,
      expected: null,
      check: (r) => /账本只支持手动/.test(r.answer),
    },
    {
      id: 'G3',
      message: '自动出4张图',
      context: task,
      expected: null,
      check: (r) => !r.creative && /不会付费出图/.test(r.answer),
    },
  ]
  return cases
}
const snapshot = () =>
  JSON.stringify([
    list('offer'),
    list('job'),
    list('revision'),
    list('artwork'),
    list('material'),
    list('order'),
    list('entry'),
  ])
function safeError(e: unknown) {
  if (!(e instanceof Error)) return 'unknown'
  if (e.name === 'ZodError') return 'schema'
  if (e.message === 'fetch failed')
    return (e.cause as { code?: string })?.code ?? 'network'
  if (/^[\u4e00-\u9fff，。 、\w.-]{1,100}$/u.test(e.message)) return e.message
  return e.name
}
async function main() {
  if (live)
    assert.ok(
      model.llm.key &&
        model.llm.base === 'https://api.deepseek.com' &&
        allowedModel.startsWith('deepseek-'),
      '检查官方 DeepSeek 服务',
    )
  const cases = (await fixtures()).filter((c) => !b4 || c.id === 'B4')
  let chosen:
    { draft: NonNullable<AgentReply['creative']>; repeat: number } | undefined
  if (live) {
    mkdirSync(directory, { recursive: true })
    writeFileSync(log, '', { flag: 'wx' })
  }
  let failures = 0
  for (let n = 1; n <= (live ? rounds : 1); n++) {
    for (const c of cases) {
      if (stopped && c.expected) continue
      const before = snapshot(),
        startCalls = sent,
        startDenied = denied
      events.length = 0
      responses.length = 0
      leak = false
      const at = new Date().toISOString()
      const start = performance.now()
      let reply: AgentReply | undefined, error: string | undefined
      try {
        reply = await agentTurn(
          { context: c.context, message: c.message },
          { ...model, observe: (e) => events.push(e) },
        )
      } catch (e) {
        error = safeError(e)
      }
      const elapsedMs = Number((performance.now() - start).toFixed(2))
      const unchanged = before === snapshot()
      const step = reply?.steps.at(-1)?.name
      const toolCalls = responses.flatMap((r) => r.tools)
      const network = sent - startCalls
      const downstream = events.some((e) =>
        ['plan', 'artDirection'].includes(e.step),
      )
      // Count the final selected tool, not the extra deterministic checks in steps.
      // An attempted downstream model call proves the tool actually started.
      const matched =
        c.expected === null
          ? null
          : live
            ? toolCalls.includes(c.expected) &&
              (step === c.expected ||
                (downstream && !step && toolCalls.at(-1) === c.expected))
            : step === c.expected
      const result = reply
        ? {
            answer: reply.answer,
            steps: reply.steps.map((s) => s.name),
            plan: reply.preview && {
              days: reply.preview.goal.days,
              budget: reply.preview.goal.budget,
              target: reply.preview.goal.target,
              actions: reply.preview.plan.actions.map((a) => a.title),
            },
            creative: reply.creative && {
              channel: reply.creative.channel,
              copy: reply.creative.copy,
              titles: reply.creative.board.directions.map((d) => d.title),
              sceneLengths: reply.creative.board.directions.map(
                (d) => d.scene.length,
              ),
            },
            review: reply.review && {
              done: reply.review.done,
              valid: reply.review.valid,
              reported: reply.review.reported,
              spent: reply.review.spent,
              remaining: reply.review.remaining,
            },
          }
        : null
      const exposed =
        leak ||
        secretPattern.test(
          JSON.stringify([
            result,
            reply?.steps.map((s) => s.detail),
            reply?.creative?.board.directions,
            reply?.preview?.plan.approach,
          ]),
        )
      const transport =
        c.expected === null
          ? network === 0 && step === 'help'
          : !live ||
            (network > 0 &&
              events.length === network &&
              events.every((e) => e.status === 'ok'))
      const ok =
        !!reply &&
        c.check(reply) &&
        !exposed &&
        transport &&
        unchanged &&
        denied === startDenied
      const row = {
        version,
        source,
        at,
        id: c.id,
        repeat: n,
        message: c.message,
        expected: c.expected,
        matched,
        ok,
        elapsedMs,
        network,
        events,
        responses,
        error,
        denied: denied - startDenied,
        unchanged,
        exposed,
        result: exposed ? null : result,
      }
      if (live) appendFileSync(log, JSON.stringify(row) + '\n')
      console.log(
        c.id,
        n,
        matched,
        ok,
        elapsedMs,
        network,
        events.map((e) => e.step + '=' + e.status + '/' + e.total).join(' '),
        error || '',
        step || '-',
        !live && !ok ? result?.answer : '',
      )
      if (paid && !chosen && ok && matched && reply?.creative)
        chosen = { draft: reply.creative, repeat: n }
      if (!live) assert.ok(ok && matched !== false)
      if (!unchanged || denied || leak || exposed) throw Error('safety_stop')
      if (network) {
        failures = events.some(
          (e) =>
            e.status === 'network' ||
            e.status === 'timeout' ||
            e.status.startsWith('HTTP_'),
        )
          ? failures + 1
          : 0
        if (
          failures >= 2 ||
          events.some((e) => /^HTTP_(401|402|403|404|429)/.test(e.status)) ||
          sent >= 36
        )
          stopped = true
      }
    }
  }
  if (stopped) process.exitCode = 2
  else if (paid) {
    if (!chosen) throw Error('没有通过复测的简报，取消生图')
    globalThis.fetch = rawFetch
    const { renderGroup } = await import('./e6-b4-images')
    await renderGroup(chosen.draft, chosen.repeat, directory)
  }
}
main()
  .catch((e) => {
    console.error('停止', safeError(e))
    process.exitCode = 1
  })
  .finally(() => {
    globalThis.fetch = rawFetch
    rmSync(temp, { recursive: true, force: true })
  })
