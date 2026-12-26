// Offline visual review for the B+ fixtures. No access to credentials, saved policies or network.
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { compose } from '../lib/draw'
import { themeKeys, themes, localWords } from '../lib/themes'
import { parsePolicy } from '../lib/policy'
import { samples, day } from '../lib/shared'

const dir = 'output/bplus'
const output = dir + '/review'
GlobalFonts.registerFromPath('public/assets/NotoSansSC.ttf', 'Campus')
const plan = parsePolicy(
  samples[0] + '激活后前12个月月租29元，第13个月起恢复39元/月。',
).plan
async function main() {
  mkdirSync(output, { recursive: true })
  const chosen = process.argv.slice(2)
  const batches = chosen.length ? chosen : ['run2-minimax', 'run5-qwen']
  if (batches.some((s) => !/^[a-z0-9-]+$/.test(s)))
    throw Error('批次名格式错误')
  const board = createCanvas(64 + 356 * 3, 120 + batches.length * 706)
  const g = board.getContext('2d')
  g.fillStyle = '#f0f3f8'
  g.fillRect(0, 0, board.width, board.height)
  g.fillStyle = '#112749'
  g.font = 'bold 32px Campus'
  g.fillText('通销智绘    /    海报底图盲评', 32, 54)
  g.font = '20px Campus'
  g.fillText(
    '同一模拟政策与模板文字    ·    每组展示首张成图    ·    仅供核对',
    32,
    92,
  )
  const index = []
  for (const [i, batch] of batches.entries()) {
    const rows = readFileSync(dir + '/' + batch + '-image.jsonl', 'utf8')
      .trim()
      .split('\n')
      .map((s) => JSON.parse(s))
    const letter = String.fromCharCode(65 + i)
    index.push(letter + ' = ' + batch)
    for (const [j, theme] of themeKeys.entries()) {
      for (const row of rows.filter((r) => r.name === theme && r.pass)) {
        const image = await loadImage(dir + '/' + row.result)
        Object.defineProperty(image, 'src', { set: () => {} })
        Object.assign(globalThis, {
          document: {
            createElement: () => createCanvas(1, 1),
            fonts: { load: async () => [true] },
          },
          Image: class {
            constructor() {
              return Object.assign(image, { decode: async () => {} })
            }
          },
        })
        const png = await compose(plan, {
          ...localWords(theme, plan),
          date: day(),
          theme,
          version: 'review',
          bg: 'review',
          copy: '',
        })
        const file = letter + '-' + theme + '-' + row.repeat + '.png'
        writeFileSync(
          output + '/' + file,
          Buffer.from(png.split(',')[1], 'base64'),
        )
        const art = await loadImage(png)
        if (art.width !== 1080 || art.height !== 1920) throw Error('尺寸不符合')
        if (row.repeat === 1) {
          const x = 32 + j * 356,
            y = 128 + 706 * i
          g.fillStyle = '#112749'
          g.font = 'bold 22px Campus'
          g.fillText(letter + '   /   ' + themes[theme].name, x, y + 20)
          g.drawImage(art, x, y + 42, 342, 608)
        }
      }
    }
  }
  writeFileSync(output + '/index.txt', index.join('\n'))
  writeFileSync(dir + '/compare.jpg', board.toBuffer('image/jpeg', 94))
}
main()
