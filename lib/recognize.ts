import { spawn } from 'node:child_process'
import { join } from 'node:path'
import sharp from 'sharp'
import { z } from 'zod'
import { chat, config } from './services'

type Cell = { text: string; x: number; y: number; h: number; score: number }
type Config = ReturnType<typeof config>
export function visionMode(cfg: Config) {
  return Object.values(cfg.vision).some(Boolean)
    ? '视觉模型'
    : process.platform === 'darwin'
      ? '系统文字识别'
      : '未配置'
}
function recognize(data: Buffer): Promise<Cell[]> {
  return new Promise((resolve, reject) => {
    const task = spawn(
      '/usr/bin/swift',
      [join(process.cwd(), 'scripts/ocr.swift')],
      { timeout: 60000, stdio: ['pipe', 'pipe', 'ignore'] },
    )
    const chunks: Buffer[] = []
    task.on('error', reject)
    task.stdout.on('data', (c) => chunks.push(c))
    task.stdin.on('error', reject)
    task.stdin.end(data)
    task.on('close', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString()))
      } catch (e) {
        reject(e)
      }
    })
  })
}
function withNotes(rows: string[], notes: string[]) {
  // A shared or ambiguous footnote must stop *every* affected row. Keep
  // it visible in the editable transcription, never assign it as a fact.
  const note = notes.length
    ? '，【待核实】表外注记请逐款核对：' + notes.join('；')
    : ''
  return rows.map((row) => row + note).join('\n')
}

// Treat a price cell as the row anchor. Merge a row-spanning carrier label only
// when the whole section has one unambiguous label. Keep uncertain text for review.
export function lines(cells: Cell[]) {
  const sorted = cells.sort((a, b) => a.y - b.y)
  const headers = sorted.filter((c) => c.text.includes('资费详情'))
  const uncertain = () =>
    '【待核实】请对照原图逐款核对资费和佣金后重新分行。\n' + plain(sorted)
  const out: string[] = []
  const used = new Set<Cell>()
  for (const [i, head] of headers.entries()) {
    const part = sorted.filter(
      (c) => c.y > head.y + 0.01 && c.y < (headers[i + 1]?.y ?? 1) - 0.01,
    )
    const cards = [
      ...new Set(
        part
          .map((c) => c.text.match(/(联通|电信|移动)(校园卡|流量卡)/)?.[0])
          .filter(Boolean),
      ),
    ]
    const prices = part.filter(
      (c) => Math.abs(c.x - head.x) < 0.08 && /\d+\s*元/.test(c.text),
    )
    const com = cells.find(
      (c) => Math.abs(c.y - head.y) < 0.02 && /佣金/.test(c.text),
    )
    if (cards.length !== 1 || !prices.length || !com) return uncertain()
    if (
      part.filter((c) => c.x >= com.x - 0.06 && /^\d+$/.test(c.text.trim()))
        .length !== prices.length
    )
      return uncertain()
    const heading = sorted.find(
      (c) => Math.abs(head.y - c.y) < 0.02 && /产品套餐介绍/.test(c.text),
    )
    const city = heading?.text.split(/联通|电信|移动/)[0] || ''
    for (const [j, p] of prices.entries()) {
      const row = part.filter(
        (c) =>
          Math.abs(c.y - p.y) < Math.max(0.03, p.h * 1.6) &&
          Math.abs(c.y - p.y) <= Math.abs(c.y - (prices[j + 1]?.y ?? 2)) &&
          Math.abs(c.y - p.y) < Math.abs(c.y - (prices[j - 1]?.y ?? -1)),
      )
      const info = row
        .filter((c) => c.x < head.x - 0.09)
        .map((c) => c.text.replace(cards[0]!, ''))
        .join('')
        .trim()
      const values = row.filter((c) => c.x >= com.x - 0.06)
      const amount = values.filter((c) => /^\d+$/.test(c.text.trim()))
      if (
        amount.length !== 1 ||
        !info ||
        Math.abs(p.y - amount[0].y) > Math.max(0.024, p.h) ||
        amount[0].score < 0.4 ||
        p.score < 0.4
      )
        return uncertain()
      const remark = values
        .filter((c) => c !== amount[0])
        .map((c) => c.text)
        .join('')
      const action = row.find(
        (c) =>
          c.x > p.x + 0.08 &&
          c.x < com.x - 0.06 &&
          /新开|携转|转网/.test(c.text),
      )
      used.add(p)
      if (action) used.add(action)
      for (const c of row) {
        if (c.x < head.x - 0.09 || values.includes(c)) used.add(c)
      }
      out.push(
        [
          city + cards[0],
          info,
          p.text,
          action?.text,
          '代理佣金' + amount[0].text + '元',
          remark && '结算备注' + remark,
        ]
          .filter(Boolean)
          .join('，'),
      )
    }
  }
  if (!out.length) return plain(sorted)
  const notes = sorted.filter(
    (c) =>
      !used.has(c) &&
      !/^(?:套餐名称|.{0,10}产品套餐介绍|资费详情|办理类型|佣金价格|佣金|(?:联通|电信|移动)(?:校园卡|流量卡|线上产品最新政策通知))$/.test(
        c.text.trim(),
      ),
  )
  return withNotes(
    out,
    notes.map((c) => c.text),
  )
}
function plain(sorted: Cell[]) {
  const groups: Cell[][] = []
  for (const c of sorted) {
    const last = groups.at(-1)
    if (last && Math.abs(last[0].y - c.y) < 0.45 * Math.max(last[0].h, c.h))
      last.push(c)
    else groups.push([c])
  }
  return groups
    .map((g) =>
      g
        .sort((a, b) => a.x - b.x)
        .map((c) => c.text)
        .join('，'),
    )
    .join('\n')
}
export async function transcribe(cfg: Config, image: string) {
  if (!/^data:image\/(png|jpeg);base64,/.test(image) || image.length > 11e6)
    throw Error('请使用 8 MB 内的 JPG 或 PNG。')
  const file = sharp(Buffer.from(image.split(',')[1], 'base64'), {
    limitInputPixels: 16000000,
  })
  const meta = await file.metadata()
  if (!['png', 'jpeg'].includes(meta.format || ''))
    throw Error('请上传 JPG 或 PNG。')
  const bytes = await file
    .rotate()
    .resize({
      width: 2200,
      height: 3000,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .png()
    .toBuffer()
  const mode = visionMode(cfg)
  if (mode === '视觉模型') {
    const r = await chat(
      { ...cfg, llm: cfg.vision },
      '只输出一个 JSON 对象 {"rows":["完整套餐原文","另一款完整原文"],"notes":[]}。rows 是字符串数组，每款作为一个字符串，不能拆成多个JSON对象。每行以完整套餐名称开头（地区运营商卡名连写，中间无逗号），每行重复写全共用的办理条件和每月周期。必须核对表格上下方和页脚小字，共同的收费、首充、活动日期、办理限制逐款写全，无法判断归属的文字原样放入 notes 字符串数组。字段用中文逗号分隔，不能使用竖线、序号、冒号或单独的表头。价格写原文，佣金前紧贴代理佣金。保留原文价格、周期、佣金、扣回和限制。无法辨认写【待核实】，不能推算、补写或猜测。',
      {},
      'data:image/png;base64,' + bytes.toString('base64'),
    )
    const output = z
      .union([
        z.object({
          rows: z.array(z.string().trim().min(4)).min(1),
          notes: z.array(z.string().trim().min(1)).default([]),
        }),
        z.object({
          text: z.string(),
          notes: z.array(z.string().trim().min(1)).default([]),
        }),
      ])
      .parse(r)
    const text = z
      .string()
      .trim()
      .min(4)
      .max(6000)
      .parse(
        withNotes(
          'rows' in output ? output.rows : output.text.split(/\n+/),
          output.notes,
        ),
      )
    const normalized = text
      .replace(/[|｜]/g, '，')
      .replace(/代理佣金[：: ]*/g, '代理佣金')
      .replace(/^(?:[0-9]+[.、]\s*)/gm, '')
      .replace(/\n+/g, '\n\n')
    return z.string().max(6000).parse(normalized)
  }
  if (mode === '未配置') throw Error('请配置视觉模型，或改用文字录入。')
  const cells = await recognize(bytes)
  if (!cells.length) throw Error('未识别到文字，请换清晰截图。')
  return lines(cells)
}
