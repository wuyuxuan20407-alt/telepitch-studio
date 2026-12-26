import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { checkedScene } from './visual'
import type { Config } from './providers'
import { discardStage, read, stage, staged, transact, valid } from './storage'
import type { Board, Brief } from './studio'
import type { Theme } from './themes'
import {
  channels,
  fit,
  formatOf,
  formats,
  remainingGoal,
  type Offer,
} from './work'

type Data = Record<string, unknown>
type Grant = { ticket: string; expires: number; model: string }
type Approval = {
  expires: number
  group: number
  channel: string
  theme: Theme
  source: string
  batchIssued?: boolean
  grants: Record<number, Grant>
}
export type Session = Board & {
  task?: string
  index?: number
  offer: string
  channel: string
  brief: Brief
  approval?: Approval
}
export type AssistantBoard = Session & { approval: Approval }
const uuid = z.string().uuid()
const slot = z.number().int().min(0).max(3)
const stamp = (parts: unknown[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex')

// Only the chosen action matters. Completing an unrelated action shouldn't
// invalidate a review, but editing or completing this one must.
export function creativeSource(
  offer: Offer,
  args: {
    job?: string
    index?: number
    channel: string
    format: string
    group: number
  },
) {
  const { job, index, channel, format, group } = args
  const o = valid(offer.id)
  if (o.at !== offer.at || o.revision !== offer.revision)
    throw Error('政策版本已变化，请重新生成创意。')
  if (o.review.plan.start && o.review.plan.start > Date.now())
    throw Error('活动尚未开始，暂不能制作素材。')
  const j = job ? read('job', job) : undefined
  const action = index === undefined ? undefined : j?.plan?.actions[index]
  if (
    !channels.includes(channel) ||
    formats[formatOf(channel)] !== format ||
    (!j && index !== undefined) ||
    (j &&
      (!j.active ||
        j.demo !== o.demo ||
        j.goal.group !== group ||
        j.plan?.main !== o.id ||
        !action ||
        action.done ||
        action.asset !== '素材' ||
        action.channel !== channel ||
        (action.offer && action.offer !== o.id) ||
        fit(o, remainingGoal(j), Date.now())))
  )
    throw Error('素材动作或推广渠道已变化，请重新选择。')
  return stamp([
    o.id,
    o.revision,
    o.at,
    o.confirmed,
    o.demo,
    o.review.plan,
    j?.id,
    j?.at,
    j?.goal,
    index,
    action,
  ])
}

export function assistantBoard(o: Offer, data: Data): AssistantBoard {
  const b = staged<Session>('board:' + uuid.parse(data.board))
  const a = b.approval
  if (!a || b.offer !== o.id || a.expires <= Date.now())
    throw Error('创意简报已失效或与政策不符，请重新生成。')
  if (
    (data.job !== undefined && data.job !== b.task) ||
    (data.task !== undefined && data.task !== b.task) ||
    (data.index !== undefined && data.index !== b.index) ||
    (data.id !== undefined && data.id !== b.offer) ||
    (data.revision !== undefined && data.revision !== o.revision) ||
    a.source !==
      creativeSource(o, {
        job: b.task,
        index: b.index,
        channel: a.channel,
        format: b.channel,
        group: a.group,
      })
  )
    throw Error('政策版本或任务动作已变化，请重新生成创意。')
  return { ...b, approval: a }
}

function requireImage(cfg: Config) {
  if (
    cfg.provider === 'local' ||
    !cfg.image.key ||
    !cfg.image.model ||
    !cfg.image.base
  )
    throw Error('请选择已配置的在线生图模型，自由创作不使用本地底图。')
}

// Persist only a fingerprint, never provider credentials. An API key, model,
// route or size change between approval and render needs a fresh approval.
function imageStamp(cfg: Config) {
  requireImage(cfg)
  return stamp([cfg.models.selected.image, cfg.provider, cfg.image, cfg.size])
}

function replace(b: AssistantBoard) {
  const key = 'board:' + b.id
  discardStage(key)
  stage(key, b, b.approval.expires - Date.now())
}

export function authorizeArt(o: Offer, data: Data, cfg: Config) {
  const slots = z
    .union([
      z.tuple([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
      z.tuple([slot]),
    ])
    .parse(data.slots)
  const model = imageStamp(cfg)
  if (data.confirmed !== true || data.model !== cfg.image.model)
    throw Error('请核对所选生图模型与张数，并确认付费生图。')
  return transact(() => {
    const b = assistantBoard(o, data)
    const a = b.approval
    const now = Date.now()
    if (slots.length === 1 && !a.batchIssued)
      throw Error('请先确认首批四张，再单独重绘。')
    if (
      (slots.length === 4 && a.batchIssued) ||
      slots.some((i) => a.grants[i]?.expires > now)
    )
      throw Error('请勿重复确认生图。如需再次制作，请单张重绘。')
    // A cached brief may predate the pose check. Validate the full selection
    // before authorizing any of the parallel, billable requests.
    for (const i of slots)
      checkedScene(b.directions[i].scene, b.brief.prompt, i)
    const grant = {
      ticket: randomUUID(),
      expires: Math.min(now + 5 * 60_000, a.expires),
      model,
    }
    if (slots.length === 4) a.batchIssued = true
    for (const i of slots) a.grants[i] = grant
    replace(b)
    return grant.ticket
  })
}

// Consume BEFORE calling the provider, even if the call subsequently fails.
// Re-read inside BEGIN IMMEDIATE to serialize duplicate and parallel requests.
export function claimRender(o: Offer, data: Data, cfg: Config) {
  const i = slot.parse(data.slot)
  requireImage(cfg)
  const b = staged<Session>('board:' + uuid.parse(data.board))
  if (b.offer !== o.id) throw Error('创意方案与政策不匹配。')
  if (!b.approval) {
    if (data.ticket !== undefined) throw Error('授权与创意方案不匹配。')
    return { board: b, dir: b.directions[i] }
  }
  return transact(() => {
    const board = assistantBoard(o, data)
    const grant = board.approval.grants[i]
    if (
      !grant ||
      grant.ticket !== data.ticket ||
      grant.expires <= Date.now() ||
      grant.model !== imageStamp(cfg)
    )
      throw Error('生图授权无效、已使用或已过期，请重新确认。')
    delete board.approval.grants[i]
    replace(board)
    return { board, dir: board.directions[i] }
  })
}
