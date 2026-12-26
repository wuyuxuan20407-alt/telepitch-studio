import { validateQR } from './qr'
import type { Piece } from './studio'

// The clean PNG stays separate. Only a confirmed overlay can replace it for
// preview and download. Neither the overlay nor the code enters a Piece.
export type PersonalOverlay =
  { pending: HTMLCanvasElement; png?: never } | { pending?: never; png: string }

export async function replaceCode(
  file: File,
  show: (overlay: PersonalOverlay | undefined) => void,
) {
  show(undefined)
  try {
    show({ pending: await validateQR(file) })
  } catch (e) {
    const detail = e instanceof Error ? e.message : '图片无法识别，请重新选择。'
    throw Error('当前海报不带微信码。' + detail)
  }
}

export type Tile = {
  status: 'queued' | 'loading' | 'ready' | 'failed'
  piece?: Piece
  url?: string
  error?: string
  // Only the last verified piece is selectable. A redraw may have acquired a
  // new background, or even a PNG, without passing the final version check.
  resume?: { piece: Piece; url?: string }
}

export async function renderTile(
  previous: Tile | undefined,
  generate: () => Promise<Piece>,
  compose: (piece: Piece) => Promise<string>,
  verify: () => Promise<unknown>,
): Promise<Tile> {
  let piece = previous?.resume?.piece
  let url = previous?.resume?.url
  try {
    piece ??= await generate()
    url ??= await compose(piece)
    await verify()
    return { status: 'ready', piece, url }
  } catch (e) {
    return {
      ...previous,
      status: 'failed',
      resume: piece ? { piece, url } : undefined,
      error: e instanceof Error ? e.message : '未收到结果，请重试。',
    }
  }
}
