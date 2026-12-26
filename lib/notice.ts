import glyphs from './glyphs.json'
import { outlines } from './work'
import type { Plan } from './shared'
const coverage = new Set(glyphs)
export async function noticeImage(plan: Plan, date: string) {
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1920
  for (const weight of [500, 700, 900]) {
    if (!(await document.fonts.load(weight + ' 42px Campus', '须知')).length)
      throw Error('字体加载失败，请重试。')
  }
  const g = canvas.getContext('2d')!
  const blue = '#204fda',
    ink = '#122044'
  g.fillStyle = '#f4f7ff'
  g.fillRect(0, 0, 1080, 1920)
  g.fillStyle = blue
  g.fillRect(0, 0, 1080, 18)
  g.fillStyle = 'white'
  g.beginPath()
  g.roundRect(42, 287, 996, 1450, 36)
  g.fill()
  function render(
    text: string,
    x: number,
    y: number,
    size: number,
    weight: number,
    color: string,
    max: number,
  ) {
    g.fillStyle = color
    g.font = weight + ' ' + size + 'px Campus'
    let line = ''
    for (const word of text.match(
      /\d{4}-\d\d-\d\d|\d+(?:\.\d+)?(?:元|GB|个月|分钟)?|./gu,
    ) || []) {
      if ([...word].some((ch) => !coverage.has(ch.codePointAt(0)!)))
        throw Error('须知有字体不支持的字符。')
      if (g.measureText(line + word).width > max) {
        g.fillText(line, x, y)
        line = ''
        y += size * 1.5
      }
      line += word
    }
    g.fillText(line, x, y)
    return y
  }
  render(plan.carrier + '   /   ' + plan.kind, 80, 110, 39, 700, blue, 900)
  render('办理前，请逐项核对', 74, 222, 82, 900, ink, 955)
  let y = 395
  for (const [i, [title, body]] of outlines(plan).entries()) {
    render('0' + (i + 1), 84, y, 40, 700, blue, 74)
    render(title, 172, y, 46, 700, ink, 785)
    y = render(body, 172, y + 70, 37, 500, '#37486b', 780) + 113
  }
  if (y > 1785) throw Error('须知过长，无法完整导出，请核实政策。')
  if (plan.period)
    render('活动有效期  ' + plan.period, 76, 1800, 35, 700, ink, 940)
  render(
    '生成于 ' + date + '    ·    AI 辅助生成    ·    办理前请核实最新政策',
    76,
    1873,
    30,
    500,
    '#445679',
    940,
  )
  return canvas.toDataURL('image/png')
}
