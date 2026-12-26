import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas'
import { toBuffer } from 'qrcode'
import { read } from '../lib/qr'
import { compose } from '../lib/draw'
import { parsePolicy } from '../lib/policy'
import { showcasePolicies, phone } from '../lib/work'
import { splitOffers } from '../lib/intake'
import { layouts } from '../lib/studio'
import type { Creative } from '../lib/shared'

GlobalFonts.registerFromPath('public/assets/NotoSansSC.ttf', 'Campus')
GlobalFonts.registerFromPath('public/assets/type/brush.ttf', 'CampusBrush')
const calls: string[] = []
function element() {
  const board = createCanvas(1, 1),
    g = board.getContext('2d')
  const paint = g.fillText.bind(g)
  g.fillText = (s, x, y) => {
    calls.push(s)
    paint(s, x, y)
  }
  return board
}
Object.assign(globalThis, {
  document: { createElement: element, fonts: { load: async () => [true] } },
})
async function source(name: string) {
  const path = 'public/interview-demo/backgrounds/' + name + '.jpg'
  const img = await loadImage(path)
  Object.defineProperty(img, 'src', {
    set(value: string) {
      assert.equal(value, path)
    },
  })
  Object.assign(globalThis, {
    Image: class {
      constructor() {
        return Object.assign(img, { decode: async () => {} })
      }
    },
  })
  return path
}
test('自由创作 · 四种构图精确叠字、活动期及独立个人码区域', async () => {
  const board = createCanvas(1488, 1304)
  const demo = 'https://u.wechat.com/LOCAL_TEST_ONLY_0000000000000000'
  const code = createCanvas(640, 640)
  code
    .getContext('2d')
    .drawImage(
      await loadImage(await toBuffer(demo, { width: 640, margin: 4 })),
      0,
      0,
    )
  const g = board.getContext('2d')
  g.fillStyle = '#edeef3'
  g.fillRect(0, 0, board.width, board.height)
  const plan = parsePolicy(
    showcasePolicies[0].raw,
    undefined,
    Date.parse('2026-12-26'),
  ).plan
  for (const [i, layout] of layouts.entries()) {
    const bg = await source(['business', 'tech', 'campus', 'campus'][i])
    const c: Creative = {
      bg,
      design: {
        layout,
        accent: ['#8c4721', '#6c55ff', '#145973', '#ff5124'][i],
      },
      title: ['把想念说给你', '与你同频', '青春正当时', '全场开聊'][i],
      sub: '新学期，和老朋友保持联系',
      demo: true,
      copy: '内部条款绝不进入画布',
      date: '2026-12-26',
      version: 'qa',
    }
    for (const qr of [false, true]) {
      calls.length = 0
      const png = await compose(
        plan,
        c,
        qr ? (code as unknown as HTMLCanvasElement) : undefined,
      )
      const result = await loadImage(png)
      assert.equal(result.width, 1080)
      assert.equal(result.height, 1920)
      const printed = calls.join('')
      for (const s of [
        plan.carrier,
        plan.kind,
        plan.price,
        plan.unit,
        plan.duration,
        plan.after,
        plan.period,
        ...plan.conditions,
        ...plan.benefits.map((b) => b.n + b.unit + b.cycle + b.label),
        c.title,
        c.sub,
        c.date,
        'AI辅助生成',
        '示例',
      ])
        assert.ok(printed.includes(s), s)
      assert.equal(printed.includes('扫码加微信咨询办理'), qr)
      assert.ok(!printed.includes(c.copy))
      if (qr) {
        const card = createCanvas(300, 330)
        card
          .getContext('2d')
          .drawImage(result, 687, 1511, 300, 330, 0, 0, 300, 330)
        assert.equal(read(card as unknown as HTMLCanvasElement).data, demo)
      }
      g.drawImage(result, 6 + i * 372, 6 + Number(qr) * 652, 360, 640)
    }
  }
  if (process.env.SAVE_QA_PREVIEW) {
    mkdirSync('output/d1', { recursive: true })
    writeFileSync('output/d1/qa-layout.jpg', board.toBuffer('image/jpeg', 95))
  }
})
test('自由创作 · 年包、强反差配色及长条件，禁止缺图时替换为预设', async () => {
  const p = parsePolicy(splitOffers(phone)[0]).plan
  const bg = await source('business')
  const c: Creative = {
    bg,
    design: { layout: 'editorial', accent: '#000000' },
    title: '共赴新学期',
    sub: '约上同学一起出发',
    copy: '',
    date: '2026-12-26',
    version: 'qa',
  }
  const rich = {
    ...p,
    benefits: [
      ...p.benefits,
      ...p.benefits,
      { n: '30', unit: 'GB', cycle: '每月', label: '全国指定应用定向流量' },
      { n: '100', unit: '条', cycle: '每月', label: '国内短信' },
    ],
  }
  for (const [i, layout] of layouts.entries()) {
    const design = { layout, accent: i % 2 ? '#ffffff' : '#000000' }
    calls.length = 0
    await compose(rich, { ...c, design })
    assert.ok(calls.includes('500'))
    assert.ok(calls.includes('元 / 一年'))
    assert.equal(calls.filter((s) => s === '每月全国通用流量').length, 2)
    assert.match(
      calls.join(''),
      /30GB每月全国指定应用定向流量100条每月国内短信/,
    )
  }
  await assert.rejects(compose(p, { ...c, bg: '' }), /缺少生成底图/)
  await assert.rejects(
    compose({ ...p, conditions: ['条款太长'.repeat(120)] }, c),
    /排版/,
  )
  await assert.rejects(compose(p, { ...c, title: '🎂' }), /字体/)
})
