import test from 'node:test'
import assert from 'node:assert/strict'
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas'
import { toBuffer } from 'qrcode'
import { compose } from '../lib/draw'
import { validateQR, read } from '../lib/qr'
import { parsePolicy } from '../lib/policy'
import { config, polish } from '../lib/services'
import { samples } from '../lib/shared'
import { forTheme, themeKeys, themes } from '../lib/themes'
import { writeFileSync } from 'node:fs'
GlobalFonts.registerFromPath('public/assets/NotoSansSC.ttf', 'Campus')
Object.assign(globalThis, {
  document: {
    createElement: () => createCanvas(1, 1),
    fonts: { load: async () => [true] },
  },
  createImageBitmap: async (file: File) => {
    const img = await loadImage(Buffer.from(await file.arrayBuffer()))
    return Object.assign(img, { close() {} })
  },
})
// Synthetic, non-routable test data only. No personal contact information.
async function fixture(value: string) {
  const buf = await toBuffer(value, { width: 640, margin: 4 })
  return new File([new Uint8Array(buf)], 'test.png', { type: 'image/png' })
}
for (const theme of themeKeys)
  test(themes[theme].name + ' / 原尺寸导出与个人码布局', async () => {
    await assert.rejects(validateQR(await fixture('https://example.org/order')))
    const token = 'https://u.wechat.com/LOCAL_TEST_ONLY_0000000000000000'
    const qr = await validateQR(await fixture(token))
    const plan = parsePolicy(samples[0] + '激活后前12个月').plan
    const c = await polish({ ...config(), online: false }, plan)
    const art = await loadImage('public' + themes[theme].asset)
    Object.assign(globalThis, {
      Image: class {
        constructor() {
          return Object.assign(art, { decode: async () => {} })
        }
      },
    })
    Object.defineProperty(art, 'src', { set: () => {} })
    const creative = forTheme({ ...c, bg: '', version: 'test' }, theme, plan)
    assert.equal(creative.copy, c.copy)
    assert.equal(creative.date, c.date)
    const png = await compose(plan, creative, qr)
    const img = await loadImage(png)
    assert.equal(img.width, 1080)
    assert.equal(img.height, 1920)
    const card = createCanvas(300, 330)
    card.getContext('2d').drawImage(img, 687, 1511, 300, 330, 0, 0, 300, 330)
    assert.equal(read(card as unknown as HTMLCanvasElement).data, token)
    if (process.env.SAVE_QA_PREVIEW) {
      const out = createCanvas(1080, 1920),
        g = out.getContext('2d')
      g.drawImage(img, 0, 0)
      g.fillStyle = '#083f45'
      g.fillRect(0, 0, 1080, 60)
      g.font = 'bold 32px Campus'
      g.fillStyle = 'white'
      g.fillText(
        '排版测试样张  ·  合成测试码，非真实微信账号，请勿发布',
        100,
        42,
      )
      writeFileSync(
        'output/' + (theme === 'campus' ? '' : theme + '-') + 'layout-test.png',
        out.toBuffer('image/png'),
      )
    }
  })

test('切换只使用对应底图，切回原样式时恢复模型结果与原确认版本', () => {
  const plan = parsePolicy(samples[0] + '激活后前12个月').plan
  const source = {
    theme: 'business' as const,
    title: '今日启程',
    sub: '话里有光',
    copy: '已确认文案',
    bg: 'image-data',
    version: 'abc',
    date: '2026-12-23',
  }
  for (const theme of themeKeys) {
    const switched = forTheme(source, theme, plan)
    assert.equal(switched.version, source.version)
    assert.equal(switched.copy, source.copy)
    assert.equal(switched.bg, theme === 'business' ? source.bg : '')
  }
  assert.equal(forTheme(source, 'business', plan), source)
})

import { showcasePolicies, phone } from '../lib/work'
import { splitOffers } from '../lib/intake'
GlobalFonts.registerFromPath('public/assets/type/brush.ttf', 'CampusBrush')
GlobalFonts.registerFromPath(
  'public/assets/type/serif-title.ttf',
  'BusinessTitle',
)
test('海报真实排版：三套公开政策、带码与无码、年包、过长条款', async () => {
  const qr = await validateQR(
    await fixture('https://u.wechat.com/LOCAL_TEST_ONLY_0000000000000000'),
  )
  const board = createCanvas(1080, 1920)
  for (const [i, theme] of themeKeys.entries()) {
    const art = await loadImage('public' + themes[theme].asset)
    Object.defineProperty(art, 'src', { set: () => {} })
    Object.assign(globalThis, {
      Image: class {
        constructor() {
          return Object.assign(art, { decode: async () => {} })
        }
      },
    })
    const review = parsePolicy(
      showcasePolicies[i].raw,
      undefined,
      Date.parse('2026-12-26'),
    )
    assert.deepEqual([...review.blocks, ...review.issues], [])
    assert.equal(review.plan.benefits.length, 3)
    for (const [row, plan] of [
      review.plan,
      review.plan,
      parsePolicy(splitOffers(phone)[0]).plan,
    ].entries()) {
      const c = {
        ...(await polish({ ...config(), online: false }, plan, theme)),
        theme,
        version: 'qa',
        demo: true,
        bg: '',
      }
      const png = await compose(plan, c, row === 1 ? qr : undefined)
      const pic = await loadImage(png)
      assert.equal(pic.width, 1080)
      assert.equal(pic.height, 1920)
      board.getContext('2d').drawImage(pic, 360 * i, 640 * row, 360, 640)
      if (row === 0)
        await assert.rejects(
          compose({ ...plan, conditions: ['很长的条件'.repeat(100)] }, c),
          /排版/,
        )
    }
  }
  if (process.env.SAVE_QA_PREVIEW)
    writeFileSync(
      'output/poster-regression.jpg',
      board.toBuffer('image/jpeg', 96),
    )
})
