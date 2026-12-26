import jsQR from 'jsqr'
export function read(c: HTMLCanvasElement) {
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  const code = jsQR(
    ctx.getImageData(0, 0, c.width, c.height).data,
    c.width,
    c.height,
  )
  if (!code) throw Error('无法完整识别，请用清晰、居中、带白边的微信个人码。')
  return code
}
export function personal(data: string) {
  return /^https:\/\/u\.wechat\.com\/[A-Za-z0-9_-]{10,160}$/.test(data)
}
export async function validateQR(file: File) {
  const header = new Uint8Array(await file.slice(0, 8).arrayBuffer())
  if (
    file.size > 8e6 ||
    !(
      (file.type === 'image/png' && header[0] === 137 && header[1] === 80) ||
      (file.type === 'image/jpeg' && header[0] === 255 && header[1] === 216)
    )
  )
    throw Error('请选择 8 MB 以内的 JPG 或 PNG 图片。')
  const img = await createImageBitmap(file)
  const w = img.width,
    h = img.height,
    a = Math.min(w, h)
  function resize(crop: boolean) {
    const c = document.createElement('canvas')
    const ratio = Math.min(1, 1100 / Math.max(w, h))
    c.width = crop ? 720 : w * ratio
    c.height = crop ? 720 : h * ratio
    const ctx = c.getContext('2d', { willReadFrequently: true })!
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, c.width, c.height)
    if (crop)
      ctx.drawImage(
        img,
        (w - a) / 2,
        (h - a) / 2,
        a,
        a,
        0,
        0,
        c.width,
        c.height,
      )
    else ctx.drawImage(img, 0, 0, c.width, c.height)
    return c
  }
  const src = resize(false),
    square = resize(true)
  img.close()
  const code = read(src)
  const { topLeftCorner, topRightCorner, bottomLeftCorner, bottomRightCorner } =
    code.location
  const xs = [
      topLeftCorner.x,
      topRightCorner.x,
      bottomLeftCorner.x,
      bottomRightCorner.x,
    ],
    ys = [
      topLeftCorner.y,
      topRightCorner.y,
      bottomLeftCorner.y,
      bottomRightCorner.y,
    ]
  const x = Math.min(...xs),
    y = Math.min(...ys)
  src.getContext('2d')!.fillRect(x, y, Math.max(...xs) - x, Math.max(...ys) - y)
  if (
    jsQR(
      src.getContext('2d')!.getImageData(0, 0, src.width, src.height).data,
      src.width,
      src.height,
    )
  )
    throw Error('请选择只含一个个人二维码的图片。')
  if (!personal(code.data))
    throw Error(
      '无法确认是微信个人加好友码。请使用本人微信个人码，或继续无码导出。',
    )
  const cropped = read(square)
  if (cropped.data !== code.data) throw Error('裁剪后码面不完整，请重新选择。')
  const { topLeftCorner: tl, bottomRightCorner: br } = cropped.location
  if (tl.x < 0 || tl.y < 0 || br.x > 720 || br.y > 720 || br.x - tl.x < 400)
    throw Error('请上传正向、居中、清晰的个人二维码。')
  return square
}
