import type { Creative, Plan } from './shared'

type Paint = string | CanvasGradient
type Helpers = {
  text: (
    s: string,
    x: number,
    y: number,
    z: number,
    max: number,
    weight: number,
    color: Paint,
    align?: CanvasTextAlign,
    outline?: number,
    stroke?: string,
    family?: string,
  ) => number
  size: (s: string, max: number, z: number, weight: number) => number
  line: (
    x: number,
    y: number,
    endX: number,
    endY: number,
    color: Paint,
    width?: number,
  ) => void
  at: (x: number, y: number, angle: number, fn: () => void) => void
  shine: (y: number, end: number, colors: string[]) => CanvasGradient
}
type Space = {
  brand: string
  duration: string
  after: string
  footer: number
  top: number
  cols: number
}

// Shift the requested hue only as far as needed for legibility on paper or on ink.
function palette(accent: string) {
  if (!/^#[\dA-Fa-f]{6}$/.test(accent)) throw Error('请重新选择主色。')
  const rgb = (hex: string) =>
    [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const mix = (a: string, b: string, t: number) => {
    const end = rgb(b)
    return (
      '#' +
      rgb(a)
        .map((start, i) =>
          Math.round(start + (end[i] - start) * t)
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    )
  }
  function luminance(hex: string) {
    const [r, g, b] = rgb(hex)
      .map((v) => v / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  let dark = accent,
    light = accent
  while (luminance(dark) > 0.14) dark = mix(dark, '#151525', 0.09)
  while (luminance(light) < 0.49) light = mix(light, '#ffffff', 0.1)
  return {
    dark,
    light,
    ink: mix(dark, '#090f1c', 0.61),
    paper: mix(accent, '#fffefa', 0.965),
  }
}

export function drawFree(
  g: CanvasRenderingContext2D,
  img: HTMLImageElement,
  p: Plan,
  c: Creative,
  { layout, accent }: NonNullable<Creative['design']>,
  { text, size, line, at, shine }: Helpers,
  { brand, duration, after, footer, top, cols }: Space,
) {
  const { dark, light, ink, paper } = palette(accent)
  const cover = layout === 'cover',
    center = layout === 'center',
    split = layout === 'split'
  const onDark = center || cover
  const body = onDark ? ink : paper,
    primary = onDark ? '#ffffff' : ink
  const tint = onDark ? light : dark
  const divider = primary + '46'
  const details = 1464 + top
  const photo = details - (center ? 318 : cover ? 96 : 260)
  // Preserve the aspect ratio of the supplied artwork. Move its focal point
  // higher when the space reserved for the conditions or code grows.
  const shift = Math.max(0, Math.ceil(670 - photo * 0.66))
  g.drawImage(img, 0, -shift, 1080, 1920)
  function fill(y: number, end: number, color: Paint) {
    g.fillStyle = color
    g.fillRect(0, y, 1080, end - y)
  }
  function fade(y: number, end: number, ...colors: string[]) {
    fill(y, end, shine(y, end, colors))
  }
  function masthead(x: number, y: number, color: string) {
    const w = text(p.carrier, x, y, 44, 210, 840, color, 'left')
    line(x + w + 30, y - 36, x + w + 30, y + 3, color, 3)
    text(p.kind, x + w + 60, y, 44, 254, 540, color, 'left')
  }
  function price(
    x: number,
    y: number,
    max: number,
    height: number,
    color: string,
    middle = false,
  ) {
    const z = size(
      p.unit,
      Math.min(230, max * 0.4),
      Math.min(66, Math.floor(height * 0.3)),
      700,
    )
    const unitWidth = g.measureText(p.unit).width
    const valueSize = size(p.price, max - unitWidth - 14, height, 900)
    const width = g.measureText(p.price).width
    const start = middle ? x - (width + 14 + unitWidth) / 2 : x
    const edge = onDark ? 4 : 0
    text(p.price, start, y, valueSize, width + 1, 900, color, 'left', edge, ink)
    text(
      p.unit,
      start + width + 14,
      y - 5,
      z,
      unitWidth + 1,
      700,
      color,
      'left',
      edge,
      ink,
    )
  }
  if (cover) {
    // Sports cover: the tariff leads. The tilted title crosses the baseline of the photograph.
    fade(0, 525, ink + 'e9', ink + 'bc', ink + '9e', ink + '00')
    masthead(64, 100, '#fff')
    at(56, 0, 0, () => {
      g.transform(1, 0, -0.11, 1, 0, 0)
      g.shadowColor = ink + 'ad'
      g.shadowBlur = 12
      price(26, 367, 510, 261, light)
      text(duration, 565, 273, 51, 406, 740, 'white', 'left', 3, ink)
      text(after, 565, 352, 52, 406, 730, 'white', 'left', 3, ink)
    })
    fade(photo - 348, photo + 20, ink + '00', ink + 'a0', ink)
    fill(photo + 20, 1920, body)
    at(534, photo - 78, -5, () => {
      g.transform(1, 0, -0.13, 1, 0, 0)
      line(-415, 4, 432, 4, accent, 26)
      text(c.title, 3, 9, 185, 907, 900, ink, 'center', 15, ink)
      text(c.title, 0, 0, 185, 907, 900, 'white', 'center', 6, ink)
    })
    text(c.sub, 540, details - 49, 44, 930, 620, light)
  } else if (center) {
    // Full-bleed artwork, a centred masthead and a single continuous night-tone field.
    fade(0, 540, ink + 'fc', ink + 'b3', ink + '00')
    text(brand, 540, 95, 41, 492, 620, light)
    for (const side of [-1, 1])
      line(540 + side * 255, 78, 540 + side * 398, 78, light, 3)
    at(540, 272, 0, () => {
      g.shadowColor = ink
      g.shadowBlur = 15
      text(c.title, 0, 0, 163, 944, 870, 'white', 'center', 4, ink)
      text(c.sub, 0, 86, 45, 930, 610, 'white', 'center', 3, ink)
    })
    fade(photo - 141, photo + 165, ink + '00', ink + 'c2', body)
    fill(photo + 165, 1920, body)
    at(540, photo + 192, 0, () => {
      g.shadowBlur = 24
      g.shadowColor = ink
      price(0, 0, 770, 245, light, true)
    })
    text(duration, 495, details - 44, 46, 440, 650, 'white', 'right')
    line(551, details - 80, 529, details - 40, light, 4)
    text(after, 585, details - 44, 46, 440, 650, 'white', 'left')
  } else {
    if (split) {
      // A vertical calligraphic column and a separate reading direction for the copy.
      const veil = g.createLinearGradient(616, 0, 1080, 0)
      veil.addColorStop(0, paper + '00')
      veil.addColorStop(1, paper + 'ea')
      fill(0, photo, veil)
      fade(0, 292, paper + 'ff', paper + 'c8', paper + '00')
      masthead(65, 104, dark)
      const title = [...c.title]
      const step = Math.min(
        178,
        Math.floor((photo - 175) / Math.max(title.length, 1)),
      )
      const start = Math.round(90 + step * 0.38)
      const end = start + step * (title.length - 1)
      title.forEach((ch, i) => {
        text(
          ch,
          887 + (i % 2 ? 10 : -4),
          start + step * i + step * 0.43,
          step * 1.24,
          step * 1.25,
          400,
          i === 0 ? dark : ink,
          'center',
          6,
          paper,
          'CampusBrush, Campus',
        )
      })
      const words = [...c.sub]
      const advance = Math.min(
        56,
        Math.floor((photo - 110) / Math.max(words.length, 1)),
      )
      const x = 887 - Math.max(135, step)
      words.forEach((ch, i) =>
        text(
          ch,
          x + (/，|。|、/.test(ch) ? 20 : 0),
          125 + i * advance - (/，|。|、/.test(ch) ? 20 : 0),
          Math.min(44, advance - 1),
          58,
          610,
          ink,
          'center',
          6,
          paper,
        ),
      )
      line(876, end + step * 0.68, 938, end + step * 0.68, dark, 7)
      fade(photo - 83, photo + 29, paper + '00', paper)
      fill(photo + 29, 1920, body)
    } else {
      fade(0, 582, paper + 'ff', paper + 'e2', paper + 'a2', paper + '00')
      masthead(68, 108, ink)
      line(591, 89, 1011, 89, dark, 3)
      text(c.title, 59, 300, 171, 966, 880, dark, 'left', 3, paper)
      text(c.sub, 73, 390, 45, 940, 590, ink, 'left', 5, paper)
      fill(photo, 1920, body)
      fill(photo, photo + 8, accent)
    }
    price(62, details - 46, 455, 228, dark)
    line(552, details - 195, 552, details - 49, divider, 3)
    text(duration, 788, details - 145, 47, 420, 810, dark)
    text(after, 788, details - 64, 45, 420, 590, ink)
  }
  line(67, details, 1013, details, divider, 2)
  for (const [i, b] of p.benefits.entries()) {
    const count = Math.min(
      cols,
      p.benefits.length - Math.floor(i / cols) * cols,
    )
    const col = 966 / count
    const x = 540 + ((i % cols) - (count - 1) / 2) * col,
      y = details + 96 + Math.floor(i / cols) * 176
    const unitSize = size(b.unit, 100, 43, 720)
    const unitWidth = g.measureText(b.unit).width
    const valueSize = size(b.n, col - unitWidth - 38, 93, 820)
    const valueWidth = g.measureText(b.n).width
    const left = x - (valueWidth + 7 + unitWidth) / 2
    text(b.n, left, y, valueSize, valueWidth + 1, 820, tint, 'left')
    text(
      b.unit,
      left + valueWidth + 7,
      y,
      unitSize,
      unitWidth + 1,
      720,
      tint,
      'left',
    )
    const label = b.cycle + b.label
    // Long regional or app-specific restrictions must remain visible. Two
    // lines fit within each benefit row without touching the next number.
    g.font = '590 32px Campus'
    if (g.measureText(label).width <= col - 16) {
      text(label, x, y + 65, 40, col - 16, 590, primary)
    } else {
      const cut = Math.ceil(label.length / 2)
      const index = /(?:指定应用|腾讯视频|定向|通用|全国)/.exec(b.label)
      const boundary = b.cycle.length + (index?.index ?? 0)
      const middle =
        Math.abs(cut - boundary) <= 2 &&
        [label.slice(0, boundary), label.slice(boundary)].every(
          (s) => g.measureText(s).width <= col - 16,
        )
          ? boundary
          : cut
      text(label.slice(0, middle), x, y + 45, 34, col - 16, 590, primary)
      text(label.slice(middle), x, y + 85, 34, col - 16, 590, primary)
    }
    if (i % cols) line(x - col / 2, y - 56, x - col / 2, y + 60, divider, 2)
  }
  line(67, footer, 1013, footer, divider)
  return primary
}
