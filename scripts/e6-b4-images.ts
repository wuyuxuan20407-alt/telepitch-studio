// Only called by the explicitly confirmed, isolated B4 run. Each slot gets
// exactly one request. Save the returned backgrounds before local layout.
import assert from 'node:assert/strict'
import { appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas'
import { compose } from '../lib/draw'
import { config, type ModelEvent } from '../lib/providers'
import { valid } from '../lib/storage'
import type { CreativeDraft, Piece } from '../lib/studio'
import { studioOp } from '../lib/studio-server'

export async function renderGroup(
  draft: CreativeDraft,
  repeat: number,
  directory: string,
) {
  assert.deepEqual(process.argv.slice(2), [
    '--deepseek',
    '--b4',
    '--confirm-qwen-four',
  ])
  const offer = valid(draft.offer)
  assert.ok(offer.demo && draft.board.directions.length === 4)
  const cfg = config({ text: 'local', vision: 'local', image: 'qwen' })
  assert.ok(
    cfg.image.key &&
      cfg.image.base === 'https://dashscope.aliyuncs.com/api/v1' &&
      cfg.image.model === 'qwen-image-3.0-pro',
  )
  const log = join(directory, 'images.jsonl')
  writeFileSync(log, '', { flag: 'wx' })
  const ref = { id: draft.offer, board: draft.board.id }
  const model = cfg.image.model
  const ticket = await studioOp(
    { ...ref, op: 'authorizeArt', slots: [0, 1, 2, 3], confirmed: true, model },
    cfg,
    offer,
  )
  assert.equal(typeof ticket, 'string')
  const pieces = new Map<number, Piece>()
  async function draw(slot: number) {
    const events: ModelEvent[] = []
    const at = new Date().toISOString()
    const filename = '0' + (slot + 1)
    try {
      const piece = (await studioOp(
        { ...ref, op: 'artRender', slot, ticket },
        { ...cfg, observe: (e) => events.push(e) },
        offer,
      )) as Piece
      assert.equal(piece.imageModel, model)
      assert.match(piece.bg, /^data:image\/jpeg;base64,/)
      writeFileSync(
        join(directory, filename + '.jpg'),
        Buffer.from(piece.bg.split(',')[1], 'base64'),
        { flag: 'wx' },
      )
      pieces.set(slot, piece)
    } finally {
      const p = pieces.get(slot)
      const row = {
        at,
        repeat,
        slot,
        model,
        events,
        ok: !!p,
        title: p?.title,
        sub: p?.sub,
        design: p?.design,
        scene: p?.scene,
        date: p?.date,
      }
      appendFileSync(log, JSON.stringify(row) + '\n')
      console.log(
        'B4',
        filename,
        model,
        events[0]?.status,
        p ? 'received' : 'failed',
      )
    }
  }
  for (const pair of [
    [0, 1],
    [2, 3],
  ]) {
    const results = await Promise.allSettled(pair.map(draw))
    if (results.every((r) => r.status === 'rejected')) break
  }
  GlobalFonts.registerFromPath('public/assets/NotoSansSC.ttf', 'Campus')
  GlobalFonts.registerFromPath('public/assets/type/brush.ttf', 'CampusBrush')
  const sheet = createCanvas(4 * 360 + 5 * 12, 640 + 24)
  const g = sheet.getContext('2d')
  g.fillStyle = '#f3f4f8'
  g.fillRect(0, 0, sheet.width, sheet.height)
  for (const [slot, piece] of pieces) {
    const img = await loadImage(piece.bg)
    Object.defineProperty(img, 'src', { set: () => {} })
    const printed: string[] = []
    Object.assign(globalThis, {
      document: {
        fonts: { load: async () => [true] },
        createElement: () => {
          const canvas = createCanvas(1, 1)
          const ctx = canvas.getContext('2d')
          const paint = ctx.fillText.bind(ctx)
          ctx.fillText = (s, x, y) => {
            printed.push(s)
            paint(s, x, y)
          }
          return canvas
        },
      },
      Image: class {
        constructor() {
          return Object.assign(img, { decode: async () => {} })
        }
      },
    })
    const p = offer.review.plan
    const url = await compose(p, piece)
    const art = await loadImage(url)
    assert.deepEqual([art.width, art.height], [1080, 1920])
    const text = printed.join('')
    for (const word of [
      p.carrier,
      p.kind,
      p.price,
      p.unit,
      ...p.conditions,
      ...p.benefits.map((b) => b.n + b.unit + b.cycle + b.label),
      piece.title,
      piece.sub,
      piece.date,
      'AI辅助生成',
      '示例',
    ])
      assert.ok(text.includes(word), '海报文字不完整')
    assert.doesNotMatch(text, /佣金|渠道甲|330|430/)
    writeFileSync(
      join(directory, '0' + (slot + 1) + '.png'),
      Buffer.from(url.split(',')[1], 'base64'),
      { flag: 'wx' },
    )
    g.drawImage(art, 12 + 372 * slot, 12, 360, 640)
  }
  assert.equal(pieces.size, 4)
  writeFileSync(
    join(directory, 'preview.jpg'),
    sheet.toBuffer('image/jpeg', 94),
    { flag: 'wx' },
  )
}
