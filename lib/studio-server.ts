import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { composeCopy, creativeWords, polish } from './services'
import { direct, imagine } from './art-director'
import {
  assistantBoard,
  authorizeArt,
  claimRender,
  creativeSource,
  type AssistantBoard,
  type Session,
} from './art-gate'
import type { Config } from './providers'
import { list, read, save, stage, staged, transact, valid } from './storage'
import { channelTexts } from './agent'
import { audiences, formats, type Offer } from './work'
import { day } from './shared'
import { themes, isTheme, forTheme, localWords, type Theme } from './themes'
import {
  styles,
  layouts,
  initialBrief,
  type Brief,
  type Board,
  type CreativeDraft,
  type Piece,
  type Shelf,
} from './studio'

const uuid = z.string().uuid()
const briefSchema = z.object({
  prompt: z.string().trim().max(300),
  style: z.enum(styles),
  color: z.union([z.literal(''), z.string().regex(/^#[0-9a-fA-F]{6}$/)]),
  layout: z.enum(['auto', ...layouts]),
})
type Data = Record<string, unknown>
export function shelf(): Shelf {
  return {
    works: list('artwork').map(
      ({
        version,
        created,
        title,
        date,
        offer,
        theme,
        design,
        imageModel,
      }) => ({
        version,
        created,
        title,
        date,
        offer,
        theme,
        design,
        imageModel,
      }),
    ),
    favorites: list('favorite')
      .filter((v) => v.liked)
      .map((v) => v.id),
  }
}
export function binding(data: Data, key: string) {
  const task = uuid.optional().parse(data.job)
  const index = z.number().int().min(0).max(6).optional().parse(data.index)
  const channel = z.enum(formats).default('朋友圈').parse(data.channel)
  if (task) {
    const job = read('job', task)
    const action = index !== undefined ? job.plan?.actions[index] : undefined
    if (
      !job.active ||
      job.plan?.main !== key ||
      action?.asset !== '素材' ||
      (action.offer && action.offer !== key)
    )
      throw Error('推广动作与当前政策不匹配。')
  }
  return { task, index, channel }
}
async function makeBoard(
  cfg: Config,
  o: Offer,
  brief: Brief,
  group: number,
  channel: string,
): Promise<Board> {
  const audience = audiences[z.number().int().min(0).max(1).parse(group)]
  const directions = await direct(cfg, o.review.plan, brief, {
    audience,
    channel,
  })
  if (directions.length !== 4) throw Error('创意方案数量不完整，请重新生成。')
  return {
    id: randomUUID(),
    directions,
    textModel: cfg.online ? cfg.llm.model : '本地规则',
  }
}

// Whitelist the preview fields. Approval state and unspent tickets stay server-side.
function preview(o: Offer, session: AssistantBoard): CreativeDraft {
  const { id, directions, textModel, task, index, channel, brief, approval } =
    session
  const p = o.review.plan
  return {
    board: { id, directions, textModel },
    offer: o.id,
    revision: o.revision,
    job: task,
    index,
    channel: approval.channel,
    format: channel,
    brief,
    theme: approval.theme,
    copy: channelTexts(composeCopy(p, directions[0].intro), p)[
      formats.indexOf(channel)
    ],
    expires: approval.expires,
    batchIssued: approval.batchIssued,
  }
}

export async function createCreativeDraft(
  o: Offer,
  cfg: Config,
  args: {
    brief: Brief
    group: number
    channel: string
    format: string
    job?: string
    index?: number
    theme: Theme
  },
): Promise<CreativeDraft> {
  const { task, index, channel } = binding(
    { ...args, channel: args.format },
    o.id,
  )
  if (!isTheme(args.theme)) throw Error('请选择有效的预设风格。')
  const source = creativeSource(o, args)
  const brief = briefSchema.parse(args.brief)
  const board = await makeBoard(cfg, o, brief, args.group, args.channel)
  if (creativeSource(o, args) !== source)
    throw Error('政策版本或任务动作已变化，请重新生成创意。')
  const ttl = 15 * 60_000
  const session: AssistantBoard = {
    ...board,
    task,
    index,
    channel,
    brief,
    offer: o.id,
    approval: {
      expires: Date.now() + ttl,
      source,
      channel: args.channel,
      group: args.group,
      theme: args.theme,
      grants: {},
    },
  }
  stage('board:' + board.id, session, ttl)
  return preview(o, session)
}

export function cachePiece(piece: Piece, assistantId?: string) {
  stage('piece:' + piece.version, { ...piece, assistantId })
  return piece
}
export function favorite(data: Data) {
  const target = z.string().parse(data.target),
    liked = z.boolean().parse(data.liked)
  if (!isTheme(target)) read('artwork', uuid.parse(target))
  save('favorite', { id: target, liked })
  return true
}
export function seed(data: Data): Brief {
  const item = read('artwork', uuid.parse(data.version))
  return item.brief
    ? {
        ...item.brief,
        prompt:
          item.scene && item.scene.length <= 300
            ? item.scene
            : item.brief.prompt,
      }
    : { ...initialBrief, prompt: themes[item.theme || 'campus'].caption }
}
function original(version: string) {
  const a = read('artwork', version)
  const { id, ...record } = a
  return { ...record, bg: read('backdrop', id).data }
}
// Older saved and staged works may predate the current copy guard. Leave
// their visual assets available for reuse, but re-check customer text on use.
function checkSavedWords(work: Piece, o: Offer) {
  if (work.textModel === '本地规则') return
  const local = work.theme && localWords(work.theme, o.review.plan)
  const fixedTitle =
    local && work.title === local.title && work.sub === local.sub
  if (
    (!fixedTitle &&
      (!creativeWords.shape.title.safeParse(work.title).success ||
        !creativeWords.shape.sub.safeParse(work.sub).success)) ||
    !creativeWords.shape.intro.safeParse(work.copy.split('\n')[0]).success
  )
    throw Error('旧作品文案未通过当前宣传检查，请复用画面并重新生成文案。')
}
function archive(o: Offer, data: Data) {
  const key = uuid.parse(data.version)
  const { assistantId, ...draft } = staged<Piece & { assistantId?: string }>(
    'piece:' + key,
  )
  if (draft.offer !== o.id) throw Error('政策与选中的作品不匹配。')
  checkSavedWords(draft, o)
  const theme = data.theme
  let piece = draft
  if (theme !== undefined) {
    if (draft.design || !isTheme(theme)) throw Error('所选版式不适用。')
    if (theme !== draft.theme || (data.local === true && draft.bg)) {
      const variant = forTheme(draft, theme, o.review.plan)
      piece = {
        ...draft,
        ...variant,
        bg: '',
        imageModel: '本地预设',
        version: randomUUID(),
      }
    }
  }
  if (piece.bg && data.approved !== true)
    throw Error('请先确认底图无字、无遮挡。如有人物，请检查手臂和手指。')
  const { bg, ...record } = piece
  return transact(() => {
    if (assistantId) {
      if (data.board !== undefined && data.board !== assistantId)
        throw Error('该作品不属于当前创意简报。')
      assistantBoard(o, { ...data, board: assistantId })
    }
    const id = piece.version
    save('artwork', { ...record, id })
    save('backdrop', { id, data: bg })
    return id
  })
}
export async function studioOp(data: Data, cfg: Config, o: Offer) {
  const offer = o.id,
    p = o.review.plan
  if (data.op === 'openWork') {
    const work = original(uuid.parse(data.version))
    if (work.offer !== offer) throw Error('作品与政策版本不匹配。')
    checkSavedWords(work, o)
    return work
  }
  if (data.op === 'saveWork') return archive(o, data)
  if (data.op === 'creativeDraft') return preview(o, assistantBoard(o, data))
  if (data.op === 'authorizeArt') return authorizeArt(o, data, cfg)
  if (data.op === 'reuseWork') {
    const source = original(uuid.parse(data.version))
    const theme =
      source.theme ||
      (p.kind === '校园卡'
        ? 'campus'
        : p.kind === '流量卡'
          ? 'tech'
          : 'business')
    const text = await polish(cfg, p, theme)
    valid(offer)
    return cachePiece({
      ...text,
      copies: channelTexts(text.copy, p),
      theme: source.design ? undefined : theme,
      design: source.design,
      bg: source.bg,
      brief: source.brief,
      scene: source.scene,
      imageModel: source.imageModel,
      textModel: cfg.online ? cfg.llm.model : '本地规则',
      demo: o.demo,
      offer,
      channel: source.channel,
      created: Date.now(),
      version: randomUUID(),
    })
  }
  if (data.op === 'artPlan') {
    const { task, index, channel } = binding(data, offer)
    const brief = briefSchema.parse(data.brief)
    const job = task ? read('job', task) : undefined
    const board = await makeBoard(
      cfg,
      o,
      brief,
      job?.goal.group ?? z.number().parse(data.group),
      job?.plan?.actions[index!]?.channel || channel,
    )
    valid(offer)
    binding(data, offer)
    stage('board:' + board.id, {
      ...board,
      brief,
      offer,
      task,
      index,
      channel,
    } satisfies Session)
    return board
  }
  if (data.op === 'artRender') {
    const { board, dir } = claimRender(o, data, cfg)
    const { task, index, channel, brief, textModel } = board
    const origin = { job: task, index, channel }
    if (!board.approval) binding(origin, offer)
    if (textModel !== '本地规则' && !creativeWords.safeParse(dir).success)
      throw Error('该创意的短句需重新核对，请重新构思。')
    const bg = await imagine(cfg, dir, brief)
    if (!bg) throw Error('没有收到图片，请重试这张。')
    if (board.approval) assistantBoard(o, data)
    else {
      valid(offer)
      binding(origin, offer)
    }
    const copy = composeCopy(p, dir.intro)
    return cachePiece(
      {
        task,
        index,
        channel,
        offer,
        brief,
        textModel,
        version: randomUUID(),
        created: Date.now(),
        scene: dir.scene,
        design: { layout: dir.layout, accent: dir.accent },
        title: dir.title,
        sub: dir.sub,
        imageModel: cfg.image.model,
        demo: o.demo,
        date: day(),
        copy,
        copies: channelTexts(copy, p),
        bg,
      },
      board.approval ? board.id : undefined,
    )
  }
  throw Error('未知的创作操作。')
}
