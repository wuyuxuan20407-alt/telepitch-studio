import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { config, analyze, polish, background } from '../lib/services'
import { parsePolicy } from '../lib/policy'
import { samples } from '../lib/shared'

test('读取配置热切换，文本和图片分开，失败不伪造文案', async (t) => {
  const cwd = process.cwd()
  const temp = mkdtempSync(join(tmpdir(), 'tp-config-'))
  process.chdir(temp)
  t.after(() => {
    process.chdir(cwd)
    rmSync(temp, { recursive: true, force: true })
  })
  function setup(model: string, provider: string) {
    writeFileSync(
      '.env.local',
      [
        'LLM_BASE_URL=https://llm.invalid/v1',
        'LLM_API_KEY=local-test-key',
        'LLM_MODEL=' + model,
        'IMAGE_BASE_URL=https://bg.invalid/v1',
        'IMAGE_PROVIDER=' + provider,
        'IMAGE_API_KEY=local-image-key',
        'IMAGE_MODEL=img',
      ].join('\n'),
    )
  }
  const requests: { url: string; body: string }[] = []
  let response: unknown = {
    fields: ['中国电信校园卡'],
    internal: ['渠道佣金120元'],
    missing: ['优惠时长'],
    conflicts: [],
  }
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests.push({ url, body: String(init.body) })
    return Response.json({
      choices: [{ message: { content: JSON.stringify(response) } }],
    })
  })
  setup('a', 'local')
  const review = await analyze(config(), samples[0])
  assert.deepEqual(review?.missing, ['优惠时长'])
  setup('b', 'dashscope')
  const confirmed = parsePolicy(samples[0] + '激活后前12个月').plan
  response = {
    title: '青春启程',
    sub: '与好友同行',
    intro: '带上期待，奔赴校园。',
  }
  const content = await polish(config(), confirmed)
  assert.ok(content.copy.includes('激活需首充100元'))
  assert.equal(JSON.parse(requests[0].body).model, 'a')
  assert.equal(JSON.parse(requests[1].body).model, 'b')
  assert.doesNotMatch(requests[1].body, /120元|渠道佣金/)
  assert.equal(await background(config()), '')
  assert.match(requests[2].url, /multimodal-generation/)
  assert.doesNotMatch(requests[2].body, /首充|电信|青春启程|155GB/)
  await background(config(), 'business')
  await background(config(), 'tech')
  assert.match(requests[3].body, /建筑摄影/)
  assert.match(requests[4].body, /玻璃圆环/)
  for (const r of requests.slice(3))
    assert.doesNotMatch(r.body, /校园|首充|电信|青春启程|155GB/)
  response = { title: '月租9元', sub: '好友同行', intro: '永久不限速' }
  await assert.rejects(polish(config(), confirmed))
})
