import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { GET, POST } from '../app/api/workspace/route'
import { phone, port } from '../lib/work'
import { initialBrief, type Board, type Piece, type Shelf } from '../lib/studio'
import { read, save } from '../lib/storage'

const cwd = process.cwd()
const temp = mkdtempSync(join(tmpdir(), 'telepitch-studio-'))
process.chdir(temp)
Object.assign(process.env, {
  TELEPITCH_DATA_DIR: temp,
  LLM_PROVIDER: 'local',
  VISION_PROVIDER: 'local',
  IMAGE_PRESET: 'local',
  MINIMAX_API_KEY: 'test-only-key',
  MINIMAX_IMAGE_MODEL: 'MiniMax-H3-Image',
  DEEPSEEK_API_KEY: 'test-only-text',
  DASHSCOPE_API_KEY: '',
})
after(() => {
  process.chdir(cwd)
  rmSync(temp, { recursive: true, force: true })
})
const local = { text: 'local', image: 'local', vision: 'local' }
const models = { ...local, image: 'minimax' }
const brief = {
  ...initialBrief,
  prompt: '橙红色的夏日天台音乐会',
  style: '手绘插画',
  color: '#CA3F11',
}
function noPrivate(body: unknown) {
  assert.doesNotMatch(
    JSON.stringify(body),
    /test-only-|data:image|橙红色的夏日天台音乐会|"brief":|"scene":|"bg":|客户端篡改/,
  )
}
async function shelf(): Promise<Shelf> {
  const r = GET()
  assert.match(r.headers.get('Cache-Control') || '', /no-store/)
  const snapshot = await r.json()
  noPrivate(snapshot)
  return snapshot.shelf
}
async function send<T = unknown>(
  op: string,
  data: object,
  status = 200,
): Promise<T> {
  const r = await POST(
    new Request('http://localhost/api/workspace', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op, models: local, ...data }),
    }),
  )
  const result = await r.json()
  assert.equal(r.status, status, op + ' / ' + result.error)
  if (status === 200) {
    assert.match(r.headers.get('Cache-Control') || '', /no-store/)
    if (result.space) noPrivate(result.space)
  } else {
    assert.equal(result.value, undefined)
    assert.equal(result.space, undefined)
    assert.ok(result.error)
  }
  return result.value
}
async function input(raw = phone) {
  const ids = await send<string[]>('intake', {
    raw,
    source: '电话转述',
    demo: true,
    vendor: '渠道甲',
  })
  for (const id of ids) {
    await send('confirm', { id, at: read('offer', id).at, confirmed: true })
  }
  return ids
}
async function image() {
  const bytes = await sharp({
    create: { width: 180, height: 320, channels: 3, background: '#C47131' },
  })
    .png()
    .toBuffer()
  return Response.json({ data: [{ b64_json: bytes.toString('base64') }] })
}

test('D1 · 四槽独立渲染与单张重试，不补预设，确认后仅保存选中版本', async (t) => {
  const [id, other] = await input()
  const count = (await shelf()).works.length
  const prompts: string[] = []
  t.mock.method(
    globalThis,
    'fetch',
    async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body))
      prompts.push(body.prompt)
      if (prompts.length === 2)
        return Response.json({ error: 'test-only-secret' }, { status: 503 })
      return image()
    },
  )
  const plan = await send<Board>('artPlan', { id, brief, group: 0 })
  assert.equal(plan.directions.length, 4)
  assert.equal(plan.textModel, '本地规则')
  const render = { id, models, board: plan.id }
  for (const extra of [
    { slot: 4 },
    { slot: -1 },
    { slot: 0, id: other },
    { slot: 0, board: randomUUID() },
    { slot: 0, models: local },
    { slot: 0, models: { ...models, image: 'qwen' } },
  ]) {
    await send('artRender', { ...render, ...extra }, 422)
  }
  assert.equal(prompts.length, 0)
  const generated: Piece[] = []
  for (const [attempt, slot] of [0, 1, 2, 3, 1].entries()) {
    const failed = attempt === 1
    const piece = await send<Piece>(
      'artRender',
      { ...render, slot, scene: '客户端篡改', price: 1 },
      failed ? 422 : 200,
    )
    if (failed) continue
    generated[slot] = piece
    assert.equal(piece.scene, plan.directions[slot].scene)
    assert.match(piece.bg, /^data:image\/jpeg/)
    assert.equal(piece.design?.accent, brief.color)
    assert.equal(piece.copies.length, 4)
    for (const c of piece.copies) {
      assert.match(c, /500 元/)
      assert.doesNotMatch(c, /渠道甲|330|430|佣金|客户端篡改/)
    }
    assert.equal(piece.imageModel, 'MiniMax-H3-Image')
  }
  assert.equal(prompts.length, 5)
  assert.equal(new Set(prompts).size, 4)
  assert.equal(prompts[1], prompts[4])
  assert.doesNotMatch(prompts.join(''), /500|330|430|佣金|客户端篡改/)
  assert.equal(new Set(generated.map((p) => p.version)).size, 4)
  assert.equal((await shelf()).works.length, count)
  const chosen = generated[1],
    version = chosen.version
  await send('openWork', { id, version }, 422)
  await send('saveWork', { id, version }, 422)
  await send('saveWork', { id: other, version, approved: true }, 422)
  await send('saveWork', { id, version, theme: 'tech', approved: true }, 422)
  const saved = await send('saveWork', {
    id,
    version,
    approved: true,
    bg: '客户端篡改',
    copies: ['客户端篡改'],
    qr: '客户端篡改',
  })
  assert.equal(saved, version)
  await send('saveWork', { id, version, approved: true })
  assert.equal((await shelf()).works.length, count + 1)
  assert.deepEqual(await send('openWork', { id, version }), chosen)
  await send('openWork', { id: other, version }, 422)
  await send('openWork', { id, version: generated[0].version }, 422)
  await send('favorite', { target: generated[0].version, liked: true }, 422)
  for (const liked of [true, true, false]) {
    await send('favorite', { target: version, liked })
    assert.equal(
      (await shelf()).favorites.filter((v) => v === version).length,
      Number(liked),
    )
  }
  await send('retire', { id })
  await send('openWork', { id, version }, 422)
  await send('artRender', { ...render, slot: 0 }, 422)
  await send('saveWork', { id, version, approved: true }, 422)
  await send('reuseWork', { id, version }, 422)
  const again = await send<typeof brief>('seed', { version })
  assert.equal(again.prompt, chosen.scene)
  const reuse = await send<Piece>('reuseWork', { id: other, version })
  assert.equal(reuse.offer, other)
  assert.notEqual(reuse.version, version)
  assert.equal(reuse.bg, chosen.bg)
  assert.deepEqual(reuse.design, chosen.design)
  assert.match(reuse.copy, /800 元/)
  assert.doesNotMatch(reuse.copy, /500|330|430|佣金|客户端篡改/)
  assert.equal(prompts.length, 5)
})
test('D1 · 模板收藏与更换后保存，失效版本不能再次取用或生成', async (t) => {
  const calls = t.mock.method(globalThis, 'fetch', () => {
    throw Error('unexpected')
  })
  const [id] = await input(port)
  await send('favorite', { target: 'unknown', liked: true }, 422)
  for (const liked of [true, false]) {
    await send('favorite', { target: 'tech', liked })
    assert.equal((await shelf()).favorites.includes('tech'), liked)
  }
  const piece = await send<Piece>('create', { id, theme: 'campus' })
  const version = await send<string>('saveWork', {
    id,
    version: piece.version,
    theme: 'tech',
    local: true,
  })
  assert.notEqual(version, piece.version)
  const saved = await send<Piece>('openWork', { id, version })
  assert.equal(saved.theme, 'tech')
  assert.equal(saved.bg, '')
  assert.equal(saved.imageModel, '本地预设')
  assert.match(saved.copy, /49 元/)
  assert.equal(
    (await shelf()).works.find((w) => w.version === version)?.theme,
    'tech',
  )
  const o = read('offer', id)
  o.review.plan.expiry = Date.now() - 500
  save('offer', o)
  await send('openWork', { id, version }, 422)
  await send('saveWork', { id, version: piece.version }, 422)
  await send('artPlan', { id, brief, group: 1 }, 422)
  assert.equal(calls.mock.callCount(), 0)
})
test('D1 · 文本只提交一次，模型权限检查先于外发，渲染期间政策作废不产生可保存作品', async (t) => {
  const [id] = await input()
  const args = { id, brief, group: 0, models: { ...models, text: 'deepseek' } }
  const calls: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push(String(init.body))
    if (url.includes('chat/completions')) {
      const directions = ['海边天台', '树荫秋千', '操场看台', '清晨窗台'].map(
        (place) => ({
          scene: place + '的音乐会，温暖侧逆光',
          title: '约你相见',
          sub: '和老朋友聊聊近况',
          intro: '想了解详情，欢迎私聊。',
          accent: '#ABCDEF',
        }),
      )
      return Response.json({
        choices: [{ message: { content: JSON.stringify({ directions }) } }],
      })
    }
    await send('retire', { id })
    return image()
  })
  await send('artPlan', args, 422)
  await send(
    'artPlan',
    { ...args, online: true, brief: { ...brief, prompt: '代理佣金330元' } },
    422,
  )
  await send(
    'artPlan',
    { ...args, online: true, job: randomUUID(), index: 0 },
    422,
  )
  assert.equal(calls.length, 0)
  const board = await send<Board>('artPlan', { ...args, online: true })
  assert.equal(calls.length, 1)
  assert.match(calls[0], /天台音乐会/)
  assert.doesNotMatch(calls[0], /330|430|渠道甲|激活满/)
  const before = await shelf()
  await send('artRender', { id, models, board: board.id, slot: 2 }, 422)
  assert.equal(calls.length, 2)
  assert.match(calls[1], /操场看台/)
  assert.doesNotMatch(calls[1], /天台音乐会|约你相见|渠道甲|佣金/)
  assert.deepEqual(await shelf(), before)
})
