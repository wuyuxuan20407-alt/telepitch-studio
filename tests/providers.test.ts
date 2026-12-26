import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { config, background, chat } from '../lib/services'
import { parsePolicy } from '../lib/policy'
import { phone, port, type Goal } from '../lib/work'
import { day } from '../lib/shared'
import { intake } from '../lib/intake'
import { retrieve, schedule } from '../lib/agent'
import { transcribe } from '../lib/recognize'
import { GET, POST } from '../app/api/workspace/route'
import type { ModelEvent } from '../lib/providers'
import { after } from 'node:test'
const cwd = process.cwd(),
  folder = mkdtempSync(join(tmpdir(), 'bplus-'))
process.chdir(folder)
process.env.TELEPITCH_DATA_DIR = folder
after(() => {
  process.chdir(cwd)
  rmSync(folder, { recursive: true, force: true })
})
writeFileSync(
  '.env.local',
  [
    'LLM_PROVIDER=local',
    'VISION_PROVIDER=local',
    'IMAGE_PRESET=local',
    'DEEPSEEK_API_KEY=test-deepseek-secret',
    'MINIMAX_API_KEY=test-minimax-secret',
    'DASHSCOPE_API_KEY=test-ali-secret',
    'LLM_BASE_URL=https://example.invalid/v1',
    'IMAGE_SIZE=720x1280',
  ].join('\n'),
)
const png = async () =>
  (
    await sharp({
      create: { width: 144, height: 256, channels: 3, background: '#ddd' },
    })
      .png()
      .toBuffer()
  ).toString('base64')
const reply = (value: unknown) =>
  Response.json({
    choices: [{ message: { content: JSON.stringify(value) } }],
    usage: { total_tokens: 25 },
  })
test('B+ 只公开选项，不能用客户端参数覆盖端点或触发静默外发', async (t) => {
  const spy = t.mock.method(globalThis, 'fetch', async () => {
    throw Error('unexpected')
  })
  const meta = await GET().json()
  assert.doesNotMatch(JSON.stringify(meta), /secret|example.invalid|api_key/i)
  assert.equal(meta.mode, '本地规则')
  assert.throws(() => config({ text: '__proto__' }))
  const models = { text: 'minimax', image: 'wan', vision: 'local' }
  for (const override of [
    { online: false },
    { online: true, models: { ...models, base: 'http://example.org' } },
  ]) {
    const r = await POST(
      new Request('http://localhost/api/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          op: 'intake',
          models,
          raw: port,
          demo: true,
          source: '电话转述',
          vendor: '渠道甲',
          ...override,
        }),
      }),
    )
    assert.equal(r.status, 422)
  }
  assert.equal(spy.mock.callCount(), 0)
})
test('B+ 厂商密钥与端点绑定，视觉独立路由，多款识别保留边界', async (t) => {
  const logs: ModelEvent[] = []
  const cfg = config(
    { text: 'deepseek', vision: 'qwen', image: 'minimax' },
    (e) => logs.push(e),
  )
  const requests: { host: string; key: string; body: string }[] = []
  const data = await png()
  t.mock.method(
    globalThis,
    'fetch',
    async (endpoint: string, init: RequestInit) => {
      requests.push({
        host: new URL(endpoint).host,
        key: (init.headers as Record<string, string>).Authorization,
        body: String(init.body),
      })
      if (endpoint.endsWith('/images/generations'))
        return Response.json({ data: [{ b64_json: data }] })
      return reply({
        rows: [
          '北京联通校园卡，代理佣金330元',
          '北京联通校园卡，代理佣金430元',
        ],
      })
    },
  )
  await chat(cfg, '内部审核', { raw: '模拟代理佣金' })
  const text = await transcribe(cfg, 'data:image/png;base64,' + data)
  assert.match(text, /330元\n\n北京联通/)
  assert.match(await background(cfg), /^data:image\/jpeg/)
  assert.deepEqual(
    requests.map((r) => [r.host, r.key]),
    [
      ['api.deepseek.com', 'Bearer test-deepseek-secret'],
      ['dashscope.aliyuncs.com', 'Bearer test-ali-secret'],
      ['api.minimax.cn', 'Bearer test-minimax-secret'],
    ],
  )
  assert.doesNotMatch(requests[2].body, /代理佣金|校园卡|base64/)
  assert.doesNotMatch(JSON.stringify(logs), /secret|模拟|代理佣金/)
  assert.deepEqual(
    logs.map((e) => e.step),
    ['analysis', 'ocr', 'image'],
  )
})
test('B+ 百炼只提交一次，按任务查图，下载无凭据，失败只降级底图', async (t) => {
  const cfg = config({ text: 'qwen', image: 'wan' })
  const data = await png()
  let count = 0
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    count++
    if (count === 1) {
      assert.equal(
        (init.headers as Record<string, string>)['X-DashScope-Async'],
        'enable',
      )
      assert.match(url, /image-generation\/generation$/)
      return Response.json({ output: { task_id: 'abc123' } })
    }
    if (count === 2) {
      assert.match(url, /tasks\/abc123$/)
      return Response.json({
        output: {
          task_status: 'SUCCEEDED',
          choices: [
            {
              message: {
                content: [{ image: 'https://example.com/fixture.jpg' }],
              },
            },
          ],
        },
      })
    }
    if (count === 3) {
      assert.equal(init.headers, undefined)
      return new Response(Buffer.from(data, 'base64'))
    }
    return Response.json({ message: 'sensitive response' }, { status: 402 })
  })
  assert.ok(await background(cfg))
  assert.equal(await background(cfg), '')
  await assert.rejects(chat(cfg, 'test', {}), /HTTP_402/)
  assert.equal(count, 5)
})
test('B+ 首次支出偏好只保留可比低首付候选，敏感问题不回显', async (t) => {
  const offers = await intake(
    { raw: phone, source: '电话转述', vendor: '渠道甲', demo: true },
    config(),
  )
  for (const o of offers) o.status = '已确认'
  const g: Goal = {
    name: '迎新',
    group: 0,
    days: 3,
    city: '北京',
    start: day(),
    kind: '校园卡新开',
    ids: offers.map((o) => o.id),
    channels: ['校园墙'],
    target: 10,
    budget: 0,
    focus: '优先减轻首次付款压力',
  }
  const cfg = config({ text: 'minimax' })
  t.mock.method(
    globalThis,
    'fetch',
    async (_url: string, init: RequestInit) => {
      const input = JSON.parse(
        JSON.parse(String(init.body)).messages[1].content,
      )
      assert.equal(input.offers.length, 1)
      assert.equal(input.offers[0].plan.price, '500')
      return reply({
        pick: 0,
        concern: '核实付款门槛',
        approach: ['核对群规'],
        titles: ['发布海报', '答疑', '办理须知'],
      })
    },
  )
  assert.equal((await schedule(cfg, g, offers)).main, offers[0].id)
  assert.doesNotMatch(
    JSON.stringify(await retrieve(cfg, offers[0], '佣金330元吗')),
    /330|佣金/,
  )
  const review = parsePolicy(port, {
    fields: ['月租49元'],
    internal: [],
    missing: ['付款方式', '到期价格'],
    conflicts: ['流量'],
  })
  assert.deepEqual(review.issues, ['请核对政策中的流量，补充对应原句。'])
})
