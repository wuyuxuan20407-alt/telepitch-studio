import test from 'node:test'
import assert from 'node:assert/strict'
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas'
import { toBuffer } from 'qrcode'
import { compose } from '../lib/draw'
import { noticeImage } from '../lib/notice'
import { parsePolicy } from '../lib/policy'
import { read } from '../lib/qr'
import { showcasePolicies } from '../lib/work'
import { layouts, type Piece } from '../lib/studio'
import { localWords, themeKeys, themes } from '../lib/themes'
import {
  renderTile,
  replaceCode,
  type PersonalOverlay,
  type Tile,
} from '../lib/studio-client'

const piece: Piece = {
  offer: 'local-demo',
  created: Date.parse('2026-12-26'),
  date: '2026-12-26',
  version: 'test',
  bg: 'public/interview-demo/backgrounds/campus.jpg',
  design: { layout: 'editorial', accent: '#235BA1' },
  title: '见面聊聊',
  sub: '约上同学一起出发',
  channel: '朋友圈',
  copy: '',
  copies: [],
}

async function setupCanvas(path: string, printed?: string[]) {
  GlobalFonts.registerFromPath('public/assets/NotoSansSC.ttf', 'Campus')
  GlobalFonts.registerFromPath('public/assets/type/brush.ttf', 'CampusBrush')
  GlobalFonts.registerFromPath(
    'public/assets/type/serif-title.ttf',
    'BusinessTitle',
  )
  const art = await loadImage(path)
  Object.defineProperty(art, 'src', { set: () => {} })
  Object.assign(globalThis, {
    document: {
      createElement: () => {
        const canvas = createCanvas(1, 1)
        if (printed) {
          const ctx = canvas.getContext('2d')
          const fill = ctx.fillText.bind(ctx)
          ctx.fillText = (s, x, y) => {
            printed.push(s)
            fill(s, x, y)
          }
        }
        return canvas
      },
      fonts: { load: async () => [true] },
    },
    createImageBitmap: async (file: File) => {
      const img = await loadImage(Buffer.from(await file.arrayBuffer()))
      return Object.assign(img, { close() {} })
    },
    Image: class {
      constructor() {
        return Object.assign(art, { decode: async () => {} })
      }
    },
  })
}

test('D2.2 · 携转运营商、首月实付和次月起优惠在三种模板、四款自由排版及须知均保留', async () => {
  const { plan, issues, blocks } = parsePolicy(
    '北京联通携号转网到北京移动，限北京本地网号码，办理地区北京，激活次月起优惠6个月月租29元，到期恢复69元，首月实付49元，每月40GB全国通用流量、300分钟国内通话，办理活动2026-09-01至2027-08-31。',
    undefined,
    piece.created,
  )
  assert.deepEqual([...issues, ...blocks], [])
  assert.equal(plan.firstMonth, '49')
  assert.equal(plan.fromCarrier, '中国联通')
  const compact = {
    ...plan,
    conditions: plan.conditions.filter((c) => !/原号码运营商|首月实付/.test(c)),
  }
  const qr = createCanvas(640, 640)
  const token = 'https://u.wechat.com/LOCAL_TEST_ONLY_0000000000'
  qr.getContext('2d').drawImage(
    await loadImage(await toBuffer(token, { width: 640, margin: 4 })),
    0,
    0,
  )
  const printed: string[] = []
  async function verify(png: string) {
    const image = await loadImage(png)
    assert.deepEqual([image.width, image.height], [1080, 1920])
    const text = printed.join('').replace(/\s/g, '')
    for (const part of [
      '中国移动',
      '限北京本地网号码',
      '次月起6个月',
      '29元/月',
      '69元/月',
      plan.period.replace(/\s/g, ''),
    ])
      assert.ok(text.includes(part), part)
    assert.equal(text.match(/中国联通/g)?.length, 1)
    assert.equal(text.match(/首月实付49元/g)?.length, 1)
    printed.length = 0
  }
  for (const theme of themeKeys) {
    const bg = 'public' + themes[theme].asset
    await setupCanvas(bg, printed)
    const creative = {
      ...piece,
      ...localWords(theme, plan),
      design: undefined,
      theme,
      bg,
    }
    await verify(await compose(plan, creative))
    await verify(
      await compose(compact, creative, qr as unknown as HTMLCanvasElement),
    )
  }
  await setupCanvas(piece.bg, printed)
  for (const layout of layouts) {
    const creative = { ...piece, design: { layout, accent: '#235BA1' } }
    await verify(await compose(compact, creative))
    await verify(
      await compose(plan, creative, qr as unknown as HTMLCanvasElement),
    )
  }
  await verify(await noticeImage(plan, piece.date))
  await verify(await noticeImage(compact, piece.date))
})

test('D2.2 · 换码先撤掉旧码，替换失败后导出的 PNG 不带旧个人码', async () => {
  await setupCanvas(piece.bg)
  const plan = parsePolicy(
    showcasePolicies[0].raw,
    undefined,
    piece.created,
  ).plan
  const clean = await compose(plan, piece)
  let overlay: PersonalOverlay | undefined
  const show = (next?: PersonalOverlay) => {
    overlay = next
  }
  const pending = () => overlay?.pending
  const exported = async () => {
    const png = await loadImage(overlay?.png ?? clean)
    assert.deepEqual([png.width, png.height], [1080, 1920])
    const card = createCanvas(300, 330)
    card.getContext('2d').drawImage(png, 687, 1511, 300, 330, 0, 0, 300, 330)
    return () => read(card as unknown as HTMLCanvasElement).data
  }
  const fixture = async (value: string) =>
    new File(
      [new Uint8Array(await toBuffer(value, { width: 640, margin: 4 }))],
      'code.png',
      { type: 'image/png' },
    )
  const token = 'https://u.wechat.com/LOCAL_TEST_ONLY_0000000000'
  await replaceCode(await fixture(token), show)
  assert.ok(pending())
  show({ png: await compose(plan, piece, pending()) })
  assert.equal((await exported())(), token)
  const invalid = await fixture('https://example.org/order')
  const attempt = replaceCode(invalid, show)
  assert.equal(overlay, undefined)
  await assert.rejects(attempt, /个人码|个人加好友码/)
  assert.equal(overlay, undefined)
  assert.throws(await exported(), /无法完整识别/)
  await replaceCode(await fixture(token + 'B'), show)
  assert.ok(pending())
  assert.throws(await exported(), /无法完整识别/)
})

test('D2.2 · 排版失败再遇核验失败，单张只调用一次生图，成功后可主动重绘', async () => {
  const calls: string[] = []
  const run = (prev?: Tile) =>
    renderTile(
      prev,
      async () => {
        calls.push('生图')
        return { ...piece, version: 'v' + calls.length }
      },
      async (candidate) => {
        calls.push('排版')
        if (calls.length === 2) throw Error('字体尚未就绪')
        return 'png-' + candidate.version
      },
      async () => {
        calls.push('核验')
        if (calls.length === 4) throw Error('核验网络中断')
      },
    )
  const layout = await run()
  assert.equal(layout.status, 'failed')
  assert.equal(layout.piece, undefined)
  assert.equal(layout.resume?.piece.version, 'v1')
  assert.equal(layout.resume?.url, undefined)
  const verify = await run(layout)
  assert.equal(verify.status, 'failed')
  assert.equal(verify.url, undefined)
  assert.equal(verify.resume?.url, 'png-v1')
  const ready = await run(verify)
  assert.equal(ready.status, 'ready')
  assert.equal(ready.resume, undefined)
  assert.equal(ready.url, 'png-v1')
  assert.deepEqual(calls, ['生图', '排版', '排版', '核验', '核验'])
  const redrawn = await run(ready)
  assert.equal(redrawn.url, 'png-v6')
  assert.deepEqual(calls.slice(5), ['生图', '排版', '核验'])
})

test('D2.2 · 重绘失败保留上张，复核前不暴露新图，没收到底图才允许重新生图', async () => {
  const old: Tile = { status: 'ready', piece, url: 'old' }
  const noImage = await renderTile(
    old,
    async () => {
      throw Error('生图失败')
    },
    async () => assert.fail(),
    async () => assert.fail(),
  )
  assert.equal(noImage.resume, undefined)
  assert.equal(noImage.url, 'old')
  const draft = await renderTile(
    noImage,
    async () => ({ ...piece, version: 'new' }),
    async () => 'new',
    async () => {
      throw Error('复核失败')
    },
  )
  assert.equal(draft.piece, piece)
  assert.equal(draft.url, 'old')
  assert.equal(draft.resume?.url, 'new')
  const done = await renderTile(
    draft,
    async () => assert.fail(),
    async () => assert.fail(),
    async () => true,
  )
  assert.equal(done.status, 'ready')
  assert.equal(done.url, 'new')
  assert.equal(done.piece?.version, 'new')
})
