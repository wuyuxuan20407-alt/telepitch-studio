import { themes } from './themes'
import glyphs from './glyphs.json'
import { publicConditions, type Creative, type Plan } from './shared'
import { read } from './qr'
import { drawFree } from './free-draw'
const coverage = new Set(glyphs)
const overflow = '必要条款无法完整排版，请核对内容或清除个人码。'

export async function compose(p: Plan, c: Creative, qr?: HTMLCanvasElement) {
  const theme = c.theme ?? 'campus',
    campus = theme === 'campus',
    tech = theme === 'tech'
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1920
  const g = canvas.getContext('2d')!
  const img = new Image()
  if (c.design && !c.bg) throw Error('自由创作缺少生成底图，请重试。')
  img.src = c.bg || themes[theme].asset
  await img.decode()
  const serif = theme === 'business' && c.title === '连接每一程'
  for (const family of [
    '500 44px Campus',
    '700 44px Campus',
    '900 44px Campus',
    ...((c.design ? c.design.layout === 'split' : campus)
      ? ['170px CampusBrush']
      : !c.design && serif
        ? ['158px BusinessTitle']
        : []),
  ]) {
    if (!(await document.fonts.load(family, c.title + '通销智绘')).length)
      throw Error('字体未就绪，请重试。')
  }
  const ink = tech ? '#f5fdff' : campus ? '#10366a' : '#0a2749',
    blue = campus ? '#004da6' : '#0a467c',
    gold = campus ? '#ffdb43' : '#a57941',
    cyan = '#69f9ff'
  function size(
    s: string,
    max: number,
    z: number,
    w = 650,
    family = 'Campus',
    min = 32,
  ) {
    if ([...s].some((ch) => !coverage.has(ch.codePointAt(0)!)))
      throw Error('字体无法完整显示当前文字，请核对政策。')
    while (z >= min) {
      g.font = w + ' ' + z + 'px ' + family
      if (g.measureText(s).width <= max) return z
      z--
    }
    throw Error(overflow)
  }
  function text(
    s: string,
    x: number,
    y: number,
    z: number,
    max: number,
    w = 650,
    col: string | CanvasGradient = ink,
    align: CanvasTextAlign = 'center',
    outline = 0,
    stroke = '#fff',
    family = 'Campus',
  ) {
    size(s, max, z, w, family, z === 32 ? 28 : 32)
    g.textAlign = align
    g.fillStyle = col
    if (outline) {
      g.strokeStyle = stroke
      g.lineWidth = outline
      g.strokeText(s, x, y)
    }
    g.fillText(s, x, y)
    return g.measureText(s).width
  }
  function line(
    x: number,
    y: number,
    x2: number,
    y2: number,
    col: string | CanvasGradient,
    width = 2,
  ) {
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(x2, y2)
    g.strokeStyle = col
    g.lineWidth = width
    g.stroke()
  }
  function at(x: number, y: number, angle: number, fn: () => void) {
    g.save()
    g.translate(x, y)
    g.rotate((angle * Math.PI) / 180)
    fn()
    g.restore()
  }
  function shine(y: number, z: number, colors: string[]) {
    const v = g.createLinearGradient(0, y, 0, z)
    colors.forEach((color, i) => v.addColorStop(i / (colors.length - 1), color))
    return v
  }
  function star(x: number, y: number, r: number) {
    at(x, y, 0, () => {
      g.beginPath()
      g.moveTo(-r, 0)
      for (let j = 0; j < 4; j++) {
        g.quadraticCurveTo(0, 0, 0, -r * 0.65)
        g.rotate(Math.PI / 2)
      }
      g.fillStyle = '#eeffff'
      g.fill()
    })
  }
  function ribbon(y: number, half: number, h: number, color: string) {
    g.beginPath()
    g.moveTo(-half, y - h)
    g.lineTo(half, y - h)
    g.lineTo(half - 14, y)
    g.lineTo(half, y + h)
    g.lineTo(-half, y + h)
    g.lineTo(-half + 14, y)
    g.closePath()
    g.fillStyle = color
    g.fill()
  }
  // Reserve all terms, date, optional personal code and benefit rows before drawing any artwork.
  const conditions = publicConditions(p)
  const notes = qr
    ? [...conditions, ...(p.period ? ['办理活动', p.period] : [])]
    : [conditions.join('  ·  '), p.period && '办理活动  ' + p.period].filter(
        Boolean,
      )
  const noteWidth = qr ? 552 : 958
  const rows: string[] = []
  for (const note of notes) {
    g.font = '600 38px Campus'
    let row = ''
    for (const word of note.match(
      /原号码运营商为中国(?:联通|移动|电信)|首月实付\d+(?:\.\d+)?元|\d{4}-\d{2}-\d{2}|\d+(?:\.\d+)?(?:元|个月|GB|分钟)?|./gu,
    ) || []) {
      if (row && g.measureText(row + word).width > noteWidth) {
        rows.push(row.trim())
        row = ''
      }
      row += word
    }
    if (row.trim()) rows.push(row.trim())
  }
  const footer = Math.min(qr ? 1495 : 1680, 1920 - 116 - rows.length * 60)
  const count = p.benefits.length,
    cols = count === 4 ? 2 : Math.min(count, 3)
  if (count < 1 || count > 6) throw Error(overflow)
  const top = footer - 1680 - (count > 3 ? 176 : 0)
  if (top < -475) throw Error(overflow)
  const brand = p.carrier + '  ·  ' + p.kind
  const duration = p.duration || (p.unit === '元/月' ? '套餐月租' : '套餐总价')
  const after = p.after
    ? '到期恢复 ' + p.after + ' 元/月'
    : p.unit === '元/月'
      ? p.kind
      : p.unit.replace('元 / ', '') + '包期'
  const price = p.price,
    unit = p.unit
  g.lineJoin = 'round'
  g.lineCap = 'round'
  if (c.design) {
    const foreground = drawFree(
      g,
      img,
      p,
      c,
      c.design,
      { text, line, size, shine, at },
      {
        brand,
        duration,
        after,
        footer,
        top,
        cols,
      },
    )
    return finish(foreground, foreground + 'd8')
  }
  if (campus) {
    g.drawImage(img, 0, 0, 1080, 1920)
    at(542, 79, -4, () => {
      ribbon(0, 235, 33, ink)
      text(brand, 0, 14, 39, 414, 760, 'white')
    })
    at(540, 260, -6, () => {
      g.transform(1, 0, -0.15, 1, 0, 0)
      g.beginPath()
      g.moveTo(-435, 112)
      g.quadraticCurveTo(-50, 73, 444, 118)
      g.lineTo(414, 141)
      g.quadraticCurveTo(0, 106, -456, 138)
      g.fillStyle = gold
      g.fill()
      const chars = Array.from(c.title)
      const step = Math.min(209, 936 / chars.length)
      chars.forEach((ch, i) =>
        at(
          (i - (chars.length - 1) / 2) * step,
          i % 2 ? 87 : 80,
          i === 0 ? -5 : 2,
          () => {
            g.shadowOffsetY = 8
            g.shadowColor = '#00387870'
            text(
              ch,
              0,
              0,
              Math.min(230, step * 1.17),
              step * 1.18,
              400,
              blue,
              'center',
              19,
              'white',
              'CampusBrush, Campus',
            )
          },
        ),
      )
    })
    at(542, 435, -3, () => {
      ribbon(0, 354, 34, blue)
      text(c.sub, 0, 14, 38, 660, 650, 'white')
    })
    for (const [x, y, x2, y2] of [
      [918, 105, 933, 61],
      [949, 116, 987, 78],
      [971, 141, 1009, 132],
    ]) {
      line(x, y, x2, y2, 'white', 21)
      line(x, y, x2, y2, gold, 13)
    }
    if (!c.bg) {
      g.save()
      g.setLineDash([13, 16])
      g.beginPath()
      g.moveTo(0, 857)
      g.bezierCurveTo(163, 906, 396, 747, 300, 708)
      g.bezierCurveTo(228, 681, 227, 822, 369, 753)
      g.quadraticCurveTo(470, 704, 502, 615)
      g.strokeStyle = 'white'
      g.lineWidth = 6
      g.stroke()
      g.restore()
      star(715, 529, 21)
      star(737, 494, 12)
    }
    g.save()
    g.beginPath()
    g.moveTo(-10, 1930)
    for (let x = -10; x < 1100; x += 6)
      g.lineTo(
        x,
        top + 1280 - 0.076 * x + Math.sin(x / 53) * 5 + Math.sin(x * 12.3) * 5,
      )
    g.lineTo(1100, 1930)
    g.closePath()
    g.fillStyle = '#fffef6'
    g.fill()
    g.clip()
    for (let i = 0; i < 1080; i += 46) line(i, 650, i, 1920, '#568fbd1c')
    for (let i = 700; i < 1920; i += 46) line(0, i, 1080, i, '#568fbd1c')
    g.restore()
  } else if (!tech) {
    g.drawImage(img, 0, 0, img.width, 2, 0, 0, 1080, 56)
    g.drawImage(img, 0, 56, 1080, 1920)
    if (c.bg) {
      g.fillStyle = shine(0, 755, ['#fffffffa', '#fffffff0', '#ffffff00'])
      g.fillRect(0, 0, 1080, 755)
    }
    text(p.carrier, 72, 111, 42, 183, 720, ink, 'left')
    line(277, 78, 277, 115, gold, 3)
    text(p.kind, 308, 111, 42, 335, 550, ink, 'left')
    const split = Math.floor(c.title.length / 2)
    for (const [i, row] of [
      c.title.slice(0, split),
      c.title.slice(split),
    ].entries()) {
      const z = Math.min(158, Math.floor(485 / row.length))
      for (const [j, ch] of Array.from(row).entries())
        text(
          ch,
          63 + j * (z + 1),
          321 + i * 181,
          z,
          z + 2,
          serif ? 400 : 700,
          ch === '一' ? gold : ink,
          'left',
          0,
          '',
          serif ? 'BusinessTitle, Campus' : 'Campus',
        )
    }
    line(76, 554, 156, 554, gold, 5)
    text(c.sub, 74, 625, 36, 535, 530, ink, 'left')
    g.beginPath()
    g.moveTo(-10, 1190 + top)
    g.bezierCurveTo(489, 1200 + top, 704, 1009 + top, 1090, 1009 + top)
    g.strokeStyle = '#d8b57e'
    g.lineWidth = 9
    g.stroke()
    g.lineTo(1090, 1950)
    g.lineTo(-10, 1950)
    g.fillStyle = '#fffefb'
    g.fill()
  } else {
    // Keep the focal point centered as the terms area grows.
    const k = 1 + top / 850
    const y = 852 + top / 2
    g.fillStyle = '#041334'
    g.fillRect(0, 0, 1080, 1920)
    g.drawImage(img, 0, y - 954 * k, 1080, 1920 * k)
    g.fillStyle = shine(0, 452, ['#030c23', '#061434ed', '#06143400'])
    g.fillRect(0, 0, 1080, 452)
    g.fillStyle = shine(1115 + top, 1420 + top, ['#04133400', '#041334'])
    g.fillRect(0, 1115 + top, 1080, 850)
    text(brand, 540, 103, 45, 454, 680)
    for (const sign of [-1, 1]) {
      line(540 + sign * 239, 85, 540 + sign * 431, 85, '#69f9ff70')
      for (let i = 0; i < 3; i++) {
        const x = 540 + sign * (251 + i * 21)
        line(x, 76, x - 10 * sign, 94, cyan, 6)
      }
    }
    at(523, 300, 0, () => {
      g.transform(1, 0, -0.205, 1, 0, 0)
      g.shadowColor = '#326bff'
      g.shadowBlur = 34
      text(c.title, 0, 9, 192, 915, 900, '#254cdc', 'center', 4, cyan)
      g.shadowBlur = 0
      text(
        c.title,
        0,
        0,
        192,
        915,
        900,
        shine(-154, 12, ['white', '#eef9ff', '#b2dfff', '#ffffff']),
        'center',
        2,
      )
    })
    text(c.sub, 540, 389, 46, 907, 570, '#c6d7ff')
    if (!c.bg)
      at(535, y, 0, () => {
        for (let i = 0; i < 180; i++) {
          const a = (i * Math.PI) / 90,
            dx = Math.cos(a),
            dy = Math.sin(a)
          if (Math.abs(dy) < 0.43) continue
          const r = i % 5 ? 7 : 16
          line(
            364 * dx,
            427 * k * dy,
            (364 + r) * dx,
            (427 + r) * k * dy,
            '#8fdcff8a',
            i % 5 ? 1.5 : 3,
          )
        }
      })
    const num = Math.round(320 * Math.sqrt(k))
    at(519, y + num * 0.17, 0, () => {
      g.transform(1, 0, -0.17, 1, 0, 0)
      g.shadowBlur = 36
      g.shadowColor = '#03123d'
      text(price, 0, 9, num, 502, 900, '#2252c2', 'center', 19, '#062055')
      g.shadowBlur = 0
      text(
        price,
        0,
        0,
        num,
        502,
        900,
        shine(-num * 0.76, 0, ['white', '#dbffff', '#86ffff', '#39daff']),
        'center',
        4,
      )
    })
    text(
      unit,
      540,
      y + num * 0.47,
      Math.round(65 * Math.sqrt(k)),
      374,
      850,
      ink,
      'center',
      8,
      '#061434',
    )
  }
  at(0, top, 0, () => {
    if (tech) {
      text(duration, 485, 1340, 48, 434, 710, cyan, 'right', 5, '#061434')
      line(550, 1298, 530, 1345, '#96c5ef', 3)
      text(after, 594, 1340, 45, 430, 640, ink, 'left', 5, '#061434')
      line(65, 1407, 1015, 1407, '#4d91c9')
      star(540, 1407, 25)
    } else {
      const col = campus ? '#f14a26' : ink
      at(62, campus ? 1403 : 1418, campus ? -5 : 0, () => {
        if (campus) g.transform(1, 0, -0.13, 1, 0, 0)
        const w = text(
          price,
          0,
          0,
          campus ? 273 : 252,
          unit === '元/月' ? 300 : 273,
          campus ? 900 : 620,
          col,
          'left',
          campus ? 22 : 0,
        )
        text(
          unit,
          w + 11,
          -6,
          campus ? 63 : 56,
          452 - w,
          campus ? 900 : 620,
          col,
          'left',
          campus ? 10 : 0,
        )
      })
      if (campus) line(590, 1302, 964, 1292, gold, 42)
      else line(548, 1244, 548, 1403, '#bea47c')
      text(
        duration,
        785,
        1309,
        49,
        414,
        campus ? 840 : 720,
        campus ? ink : blue,
      )
      text(after, 785, 1390, 44, 422, 640)
      line(72, 1453, 1008, 1453, campus ? ink : '#b2bfc6', 2)
    }
    for (const [i, b] of p.benefits.entries()) {
      const x = 540 + ((i % cols) - (cols - 1) / 2) * (976 / cols),
        y = (tech ? 1536 : 1558) + Math.floor(i / cols) * 176
      const col = tech ? ink : campus ? blue : ink
      const z = size(b.n, 976 / cols - 122, tech ? 96 : 90, 800)
      const n = g.measureText(b.n).width
      size(b.unit, 105, 43, 720)
      const start = x - (n + g.measureText(b.unit).width + 6) / 2
      text(b.n, start, y, z, n + 2, 800, col, 'left')
      text(b.unit, start + n + 6, y, 43, 105, 720, col, 'left')
      text(
        b.cycle + b.label,
        x,
        y + 66,
        39,
        976 / cols - 20,
        600,
        tech ? '#c6d7ff' : ink,
      )
      if (i % cols) {
        const xx = x - 488 / cols
        line(
          xx,
          y - 58,
          xx - (tech ? 17 : 0),
          y + 61,
          tech ? '#5088c1ab' : '#96aec770',
          3,
        )
      }
    }
  })
  const business = !tech && !campus
  if (business) {
    g.fillStyle = ink
    g.fillRect(0, footer, 1080, 1920 - footer)
  } else {
    if (campus) g.setLineDash([9, 11])
    line(64, footer, 1016, footer, tech ? '#4d91c9' : '#92a9bf', 2)
    g.setLineDash([])
  }
  return finish(campus ? ink : 'white', campus ? '#44607c' : '#b7cbe6')
  function finish(foreground: string, caption: string) {
    const start = footer + (1920 - footer - rows.length * 60) / 2 + 17
    const x = qr ? 80 : 540,
      align = qr ? 'left' : 'center'
    rows.forEach((r, i) =>
      text(
        r,
        x,
        start + i * 60,
        i ? 38 : 44,
        noteWidth,
        i ? 570 : 710,
        foreground,
        align,
      ),
    )
    text(
      (qr ? '生成 ' : '生成于 ') +
        c.date +
        (c.demo ? '·示例' : '') +
        '·AI辅助生成',
      x,
      start + rows.length * 60 + 4,
      32,
      noteWidth,
      490,
      caption,
      align,
    )
    if (qr) {
      g.fillStyle = 'white'
      g.beginPath()
      g.roundRect(687, 1511, 300, 330, 20)
      g.fill()
      const small = document.createElement('canvas')
      small.width = small.height = 252
      small.getContext('2d')!.drawImage(qr, 0, 0, 252, 252)
      if (read(qr).data !== read(small).data)
        throw Error('缩小后二维码无法识别，请替换或清除。')
      g.drawImage(small, 711, 1539)
      text('扫码加微信咨询办理', 837, 1830, 32, 300, 710, '#112254')
    }
    return canvas.toDataURL('image/png')
  }
}
