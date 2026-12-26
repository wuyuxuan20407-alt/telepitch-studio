import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Config, ModelEvent } from '../lib/providers'
import { runToolChat } from '../lib/tool-chat'

const empty = { base: '', key: '', model: '' }
const cfg: Config = {
  llm: {
    model: 'deepseek-v4-pro',
    key: 'private-key',
    base: 'https://text.invalid/v1/',
  },
  image: empty,
  vision: empty,
  size: '',
  provider: 'local',
  online: true,
  models: {
    selected: { text: 'custom', vision: 'local', image: 'local' },
    text: [],
    vision: [],
    image: [],
  },
  observe: () => {},
}
const tools = ['searchPolicies', 'comparePolicies'].map((name) => ({
  name,
  description: name,
  parameters: { type: 'object' },
}))
const call = (id: string, name = 'searchPolicies', args = '{}') => ({
  id,
  type: 'function',
  function: { name, arguments: args },
})
const response = (calls: unknown[], usage?: unknown) =>
  Response.json({
    choices: [
      {
        message: {
          content: 'untrusted-claim',
          reasoning_content: 'hidden-reasoning',
          tool_calls: calls,
        },
      },
    ],
    usage,
  })

test('E1 · 真实工具协议接续查询结果，终止工具返回后忽略剩余请求，逐轮记录实际用量', async (t) => {
  const events: ModelEvent[] = []
  const query = call('query', 'searchPolicies', '{"kind":"校园卡"}')
  const replies = [
    response([{ ...query, extra: 'hidden-reasoning' }], {
      prompt_tokens: 11,
      completion_tokens: 3,
      total_tokens: 14,
    }),
    response(
      [
        call('compare', 'comparePolicies', '{"ids":["one","two"]}'),
        call('more'),
      ],
      { total_tokens: 'malformed' },
    ),
  ]
  const trace: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://text.invalid/v1/chat/completions')
    assert.equal(
      new Headers(init.headers).get('Authorization'),
      'Bearer private-key',
    )
    const body = JSON.parse(String(init.body))
    assert.deepEqual(body.thinking, { type: 'disabled' })
    assert.deepEqual(
      body.tools,
      tools.map((fn) => ({ type: 'function', function: fn })),
    )
    if (trace.length) {
      assert.deepEqual(body.messages.slice(2), [
        { role: 'assistant', content: null, tool_calls: [query] },
        { role: 'tool', tool_call_id: 'query', content: '["one","two"]' },
      ])
    }
    return replies.shift()!
  })
  const output = await runToolChat(
    { ...cfg, observe: (e) => events.push(e) },
    '搜索',
    'private-input',
    tools,
    async (name, args) => {
      trace.push(name)
      if (name === 'searchPolicies') {
        assert.deepEqual(args, { kind: '校园卡' })
        return { result: ['one', 'two'] }
      }
      assert.deepEqual(args, { ids: ['one', 'two'] })
      return { result: 'trusted', stop: true }
    },
  )
  assert.deepEqual(trace, ['searchPolicies', 'comparePolicies'])
  assert.deepEqual(output, { result: 'trusted', events, calls: 2 })
  assert.deepEqual(
    events.map((e) => [e.step, e.input, e.output, e.total]),
    [
      ['agent', 11, 3, 14],
      ['agent', undefined, undefined, undefined],
    ],
  )
  assert.doesNotMatch(
    JSON.stringify(output),
    /private|malformed|hidden|untrusted/,
  )
})

test('E1 · 越权工具、响应截断、非对象参数及伪装成文本的成功结果都不执行', async (t) => {
  const events: ModelEvent[] = []
  const entries: [Response, RegExp][] = [
    [response([call('ok'), call('bad', 'agentConfirm')]), /未授权/],
    [response([]), /完整/],
    [
      Response.json({
        choices: [
          {
            finish_reason: 'length',
            message: { tool_calls: [call('partial')] },
          },
        ],
      }),
      /完整/,
    ],
    [response([call('1'), call('1', 'comparePolicies')]), /编号重复/],
    ...['{', 'null', '[]', '"x"', '{"budget":1e500}'].map(
      (args) =>
        [response([call('1', 'searchPolicies', args)]), /参数无效/] as [
          Response,
          RegExp,
        ],
    ),
    [
      Response.json({ error: { message: 'private-error' } }, { status: 429 }),
      /^Error: HTTP_429$/,
    ],
  ]
  let current: Response
  const fetch = t.mock.method(globalThis, 'fetch', async () => current)
  let dispatched = 0
  for (const [r, pattern] of entries) {
    current = r
    await assert.rejects(
      runToolChat(
        { ...cfg, observe: (e) => events.push(e) },
        '',
        {},
        tools,
        async () => {
          dispatched++
          return { result: 'invalid', stop: true }
        },
      ),
      pattern,
    )
  }
  assert.equal(fetch.mock.callCount(), entries.length)
  assert.equal(dispatched, 0)
  assert.ok(events.every((e) => e.status !== 'ok'))
  assert.doesNotMatch(JSON.stringify(events), /private|untrusted|agentConfirm/)
})

test('E1 · 不因参数顺序不同重复执行，最多三轮调度和八次工具调用，失败不重试', async (t) => {
  const replies = [
    response([
      call('1', 'searchPolicies', '{"city":"北京","goal":{"a":1,"b":2}}'),
    ]),
    response([
      call('2', 'searchPolicies', '{"goal":{"b":2,"a":1},"city":"北京"}'),
    ]),
    ...[1, 2, 3].map((i) =>
      response([call(String(i), 'searchPolicies', JSON.stringify({ i }))]),
    ),
    response(
      Array.from({ length: 8 }, (_, i) =>
        call(String(i), 'searchPolicies', JSON.stringify({ i })),
      ),
    ),
    response([call('1')]),
  ]
  const fetch = t.mock.method(globalThis, 'fetch', async () => replies.shift()!)
  let ran = 0
  const run = () =>
    runToolChat(cfg, '', {}, tools, async () => ({ result: ++ran }), {
      maxRounds: 100,
      maxCalls: 100,
    })
  await assert.rejects(run(), /重复请求/)
  assert.equal(ran, 1)
  await assert.rejects(run(), /轮次上限/)
  assert.equal(ran, 4)
  await assert.rejects(run(), /次数上限/)
  assert.equal(ran, 12)
  await assert.rejects(
    runToolChat(cfg, '', {}, tools, async () => {
      throw Error('工具条件不满足')
    }),
    /条件不满足/,
  )
  await assert.rejects(
    runToolChat({ ...cfg, online: false }, '', {}, tools, async () => ({
      result: ++ran,
    })),
    /config/,
  )
  assert.equal(fetch.mock.callCount(), 7)
  assert.equal(ran, 12)
})
