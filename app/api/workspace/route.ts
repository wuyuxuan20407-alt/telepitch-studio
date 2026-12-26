import {
  binding,
  cachePiece,
  favorite,
  seed,
  shelf,
  studioOp,
} from '@/lib/studio-server'
import { assistantBoard } from '@/lib/art-gate'
import { record } from '@/lib/transactions'
import { propose, decide, negotiate } from '@/lib/changes'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  list,
  save,
  read,
  valid,
  offerList,
  requireLatest,
  transact,
} from '@/lib/storage'
import { intake, checkOffer } from '@/lib/intake'
import { config, polish, background } from '@/lib/services'
import { transcribe, visionMode } from '@/lib/recognize'
import { channelTexts, schedule, retrieve } from '@/lib/agent'
import { day } from '@/lib/shared'
import {
  stateOf,
  sources,
  fit,
  remainingGoal,
  replacementActions,
  replacementAdvice,
  type Job,
} from '@/lib/work'
import { goal, checkedActions } from '@/lib/campaign-contract'
import { agentTurn, agentDecision } from '@/lib/marketing-agent'
import { isTheme } from '@/lib/themes'
export const runtime = 'nodejs'
const id = z.string().uuid()
const vendor = z.string().trim().min(1).max(60)
const input = z.object({
  raw: z.string().trim().min(4).max(6000),
  vendor,
  source: z.enum(sources),
  demo: z.boolean(),
})
function snapshot() {
  const cfg = config()
  return {
    shelf: shelf(),
    offers: offerList(),
    book: { orders: list('order'), entries: list('entry') },
    revisions: list('revision'),
    jobs: list('job'),
    mode: cfg.online ? '文本模型' : '本地规则',
    vision: visionMode(cfg),
    models: cfg.models,
    now: Date.now(),
  }
}
export function GET() {
  return Response.json(snapshot(), {
    headers: { 'Cache-Control': 'no-store' },
  })
}
const modelSchema = z.strictObject({
  text: z.string().max(20),
  vision: z.string().max(20),
  image: z.string().max(20),
})
async function execute(data: Record<string, unknown>) {
  const cfg = config(modelSchema.optional().parse(data.models))
  const onlineOps = [
    'agent',
    'intake',
    'supplement',
    'draftPlan',
    'create',
    'ask',
    'adjust',
    'negotiate',
    'artPlan',
    'reuseWork',
  ]
  if (onlineOps.includes(String(data.op)) && cfg.online && !cfg.llm.key)
    throw Error('所选文本服务未配置，请检查密钥或切换模型。')
  if (
    data.op === 'ocr' &&
    cfg.models.selected.vision !== 'local' &&
    !cfg.vision.key
  )
    throw Error('所选识别服务未配置，请检查密钥或切换识别方式。')
  if (cfg.online && !data.online && onlineOps.includes(String(data.op)))
    throw Error('文本服务已开启，请刷新后确认是否发送资料。')
  if (data.op === 'agent') return agentTurn(data, cfg)
  if (data.op === 'agentConfirm' || data.op === 'agentCancel')
    return agentDecision(data)
  if (data.op === 'favorite') return favorite(data)
  if (data.op === 'seed') return seed(data)
  if (data.op === 'ledger') return record(data)
  if (data.op === 'adjust') return propose(data, cfg)
  if (data.op === 'decide') return decide(data)
  if (data.op === 'negotiate') return negotiate(data, cfg)
  if (data.op === 'ocr') {
    if (data.mode !== visionMode(cfg))
      throw Error('识别方式已切换，请刷新确认。')
    return transcribe(cfg, z.string().parse(data.image))
  }
  if (data.op === 'intake') {
    const prev = data.previous
      ? requireLatest(id.parse(data.previous))
      : undefined
    if (prev && prev.status !== '已替代') throw Error('请先停用原政策。')
    if (prev && prev.demo !== data.demo)
      throw Error('更新政策不能变更示例或正式数据范围。')
    const batch = await intake(input.parse(data), cfg, prev)
    return transact(() => {
      // A second editor may have submitted the same predecessor during inference.
      if (prev) requireLatest(prev.id)
      for (const o of [...batch].reverse()) save('offer', o)
      return batch.map((o) => o.id)
    })
  }
  if (data.op === 'draft' || data.op === 'draftPlan') {
    const g = goal.parse(data.goal)
    const old = data.id ? read('job', id.parse(data.id)) : null
    if (old?.active) throw Error('执行中任务不可覆盖，请创建新任务。')
    const offers = g.ids.map((k) => valid(k))
    if (new Set(offers.map((o) => o.demo)).size > 1)
      throw Error('示例与正式政策请分开使用。')
    const plan =
      data.op === 'draftPlan' ? await schedule(cfg, g, offers) : undefined
    g.ids.forEach(valid)
    const job: Job = {
      id: old?.id || randomUUID(),
      at: Date.now(),
      goal: g,
      plan,
      active: false,
      demo: offers.some((o) => o.demo),
    }
    return save('job', job).id
  }
  const key = id.parse(data.id)
  if (['launch', 'action', 'rebind'].includes(String(data.op))) {
    const j = read('job', key),
      p = j.plan
    if (!p) throw Error('请先生成推广方案。')
    if (data.op === 'launch') {
      if (j.active) throw Error('请勿重复确认。')
      if (j.goal.start < day())
        throw Error('方案开始日期已过去，请返回修改推广日期。')
      const main = id.parse(data.main)
      const selected = valid(main)
      if (!j.goal.ids.includes(main) || fit(selected, j.goal, Date.now()))
        throw Error('请重新选择适用政策。')
      const acts = checkedActions(j.goal, data.actions)
      if (p.main !== main) Object.assign(p, replacementAdvice(selected, j.goal))
      j.offerHistory = [main]
      p.actions = p.actions.map((a, i) => ({ ...a, ...acts[i], offer: main }))
      j.active = true
    } else if (data.op === 'rebind') {
      const replacement = valid(id.parse(data.main))
      const current = offerList().find((o) => o.id === p.main)
      if (current && !fit(current, remainingGoal(j), Date.now()))
        throw Error('当前政策仍适用，无需换绑。')
      if (data.locations !== undefined) {
        const locations = goal
          .pick({ applyCity: true, activationCity: true, numberRegion: true })
          .parse(data.locations)
        Object.assign(j.goal, locations)
      }
      if (
        replacement.demo !== j.demo ||
        fit(replacement, remainingGoal(j), Date.now())
      )
        throw Error('请选择与原业务和日期相符的新政策。')
      const spent = list('entry').reduce(
        (total, e) =>
          total + (e.job === key && e.type === '推广支出' ? e.cents : 0),
        0,
      )
      const available = Math.round(j.goal.budget * 100) - spent
      if (replacement.id !== p.main) {
        if (j.active)
          j.offerHistory = [
            ...new Set([...(j.offerHistory ?? [p.main]), replacement.id]),
          ]
        p.actions = replacementActions(p, replacement, available)
        Object.assign(p, replacementAdvice(replacement, j.goal))
        j.goal.ids = [p.main]
      }
    } else {
      const a =
        p.actions[
          z
            .number()
            .int()
            .min(0)
            .max(p.actions.length - 1)
            .parse(data.index)
        ]
      if (!j.active) throw Error('请确认计划。')
      if (a.offer && a.offer !== p.main)
        throw Error('此动作使用旧政策，已保留完成记录。')
      if (fit(valid(p.main), remainingGoal(j), Date.now()))
        throw Error('请先核实当前政策的适用地区和日期。')
      a.done = z.boolean().parse(data.done)
      a.note = z.string().max(300).parse(data.note)
    }
    return save('job', j).id
  }
  if (data.op === 'retire') {
    const o = read('offer', key)
    o.status = '已替代'
    save('offer', o)
    return true
  }
  if (data.op === 'supplement' || data.op === 'confirm') {
    const o = requireLatest(key)
    if (o.status !== '待核对' || data.at !== o.at)
      throw Error('核对内容已变化，请刷新。')
    if (data.op === 'supplement') {
      const next = await checkOffer(
        { ...o, extra: z.string().trim().min(1).max(1500).parse(data.extra) },
        cfg,
      )
      const latest = read('offer', key)
      if (latest.at !== o.at || latest.status !== '待核对')
        throw Error('版本已变化。')
      save('offer', { ...next, at: Math.max(o.at + 1, Date.now()) })
      return true
    }
    if (
      data.confirmed !== true ||
      o.review.issues.length ||
      o.review.blocks.length ||
      stateOf(o, Date.now()) !== '待核对'
    )
      throw Error('请补齐条件并主动勾选。')
    o.status = '已确认'
    o.confirmed = Date.now()
    save('offer', o)
    return true
  }
  const o = valid(key)
  if (
    [
      'creativeDraft',
      'authorizeArt',
      'openWork',
      'saveWork',
      'reuseWork',
      'artPlan',
      'artRender',
    ].includes(String(data.op))
  )
    return studioOp(data, cfg, o)
  if (data.op === 'verify') return true
  if (data.op === 'checks') {
    o.checks = z
      .array(z.number().int().min(0).max(4))
      .max(5)
      .parse(data.checked)
    save('offer', o)
    return true
  }
  if (data.op === 'ask') {
    const answer = await retrieve(
      cfg,
      o,
      z.string().trim().min(1).max(300).parse(data.question),
    )
    valid(key)
    return answer
  }
  if (data.op === 'create') {
    const theme = data.theme
    if (!isTheme(theme)) throw Error('请确认海报模板。')
    const { task, index, channel } = binding(data, key)
    const draft = data.board !== undefined ? assistantBoard(o, data) : undefined
    if (
      draft &&
      (cfg.online ||
        cfg.provider !== 'local' ||
        task !== draft.task ||
        index !== draft.index ||
        channel !== draft.channel)
    )
      throw Error('助手预设仅支持原任务渠道和本地制作。')
    const p = o.review.plan
    const text = await polish(cfg, p, theme)
    const copies = channelTexts(text.copy, p)
    valid(key)
    let imageStatus = ''
    const bg = await background(
      {
        ...cfg,
        observe(event) {
          imageStatus = event.status
          console.info('模型调用', JSON.stringify(event))
        },
      },
      theme,
    )
    valid(key)
    if (draft) assistantBoard(o, data)
    const version = randomUUID()
    const record = {
      ...text,
      theme,
      copies,
      version,
      demo: o.demo,
      textModel: cfg.online ? cfg.llm.model : '本地规则',
      imageModel: bg
        ? cfg.image.model
        : cfg.provider === 'local'
          ? '本地预设'
          : imageStatus.startsWith('HTTP_402')
            ? '生图余额不足，已用本地预设'
            : imageStatus.includes('Unpurchased')
              ? '百炼模型不可用，已用本地预设'
              : '生图未成功，已用本地预设',
    }
    save('material', {
      ...record,
      id: version,
      offer: key,
      task,
      index,
      channel,
    })
    return cachePiece(
      {
        ...record,
        bg,
        offer: key,
        task,
        index,
        channel,
        created: Date.now(),
      },
      draft?.id,
    )
  }
  throw Error('未知操作。')
}
export async function POST(req: Request) {
  const started = Date.now()
  let op = 'unknown',
    ok = false
  try {
    if (
      !req.headers.get('content-type')?.startsWith('application/json') ||
      Number(req.headers.get('content-length')) > 12e6
    )
      throw Error('提交格式或大小不支持。')
    const data = await req.json()
    op = z
      .string()
      .regex(/^[a-zA-Z]{1,20}$/)
      .parse(data.op)
    const value = await execute(data)
    ok = true
    // A pending revision is shared by the assistant and manual execution page.
    // Pure chat, temporary previews and image payloads need no workspace refresh.
    const refresh =
      op === 'agent'
        ? !!(value as import('@/lib/assistant').AgentReply).review?.pending
        : ![
            'agentCancel',
            'ask',
            'create',
            'verify',
            'ocr',
            'openWork',
            'seed',
            'reuseWork',
            'creativeDraft',
            'authorizeArt',
            'artPlan',
            'artRender',
          ].includes(op)
    return Response.json(
      { value, space: refresh ? snapshot() : undefined },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    const reason = e instanceof Error ? e.message : ''
    const serviceError = reason.includes('AccessDenied.Unpurchased')
      ? '百炼尚未开通模型服务或当前空间无权限，请检查账号或切换模型。'
      : /^HTTP_402/.test(reason)
        ? '所选服务可用余额不足，请核对按量账户或切换模型。'
        : /^HTTP_40[13]/.test(reason)
          ? '当前模型鉴权失败或无访问权限，请检查配置。'
          : /^HTTP_429/.test(reason)
            ? '模型调用频率受限，请稍后重试。'
            : /^HTTP_|^config$|^invalid$|^shape$/.test(reason) ||
                reason === 'fetch failed' ||
                (e instanceof Error && e.name === 'TimeoutError')
              ? '模型服务暂不可用或返回格式有误，请重试或切换模型。'
              : /^(evidence|uncertain)$/.test(reason)
                ? '模型提取的条款与原文不符，请分行录入或切换模型重试。'
                : e instanceof z.ZodError &&
                    (op === 'draftPlan' || op === 'create')
                  ? '请核对输入。模型结果未通过格式或宣传内容检查时，请重试或切换模型。'
                  : ''
    const msg =
      serviceError ||
      (e instanceof z.ZodError && op !== 'create' && op !== 'draftPlan'
        ? '请核对必填项、格式及数量限制。'
        : e instanceof Error && /^[\u4e00-\u9fa5]/.test(e.message)
          ? e.message
          : op === 'ocr'
            ? '截图转录失败，请检查清晰度或视觉服务配置。'
            : '无法核对结果，请检查输入及模型配置后重试。')
    return Response.json({ error: msg }, { status: 422 })
  } finally {
    console.info('工作台', op, ok ? '成功' : '失败', Date.now() - started, 'ms')
  }
}
