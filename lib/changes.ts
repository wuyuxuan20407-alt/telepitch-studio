import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { chat } from './services'
import type { Config } from './providers'
import { list, read, save, transact, valid } from './storage'
import {
  currentFacts,
  feedbackTopic,
  topics,
  type Topic,
} from './campaign-memory'
import { day } from './shared'
import { plannedCents, remainingGoal, fit, type Action, type Job } from './work'
import {
  cents,
  planningFacts,
  sameFacts,
  summarize,
  tiers,
  yuan,
} from './ledger'
export type Revision = {
  id: string
  job: string
  feedback: string
  topic?: Topic
  source?: 'assistant' | 'manual'
  before: Action[]
  after: Action[]
  facts?: ReturnType<typeof planningFacts>
  reason: string
  spent: number
  remaining: number
  status: '待确认' | '已应用' | '已放弃'
  mode: string
  at: number
}
const id = z.string().uuid()
function active(j: Job) {
  if (!j.active || !j.plan || !j.plan.actions.some((a) => !a.done))
    throw Error('没有待调整的执行动作。')
  const o = valid(j.plan.main)
  if (fit(o, remainingGoal(j), Date.now()))
    throw Error('当前政策无法覆盖剩余日期。')
  return j.plan
}
const topic = z.enum(['注销', '资费', '资格', '网络', '获客', '咨询'])
const questions: Record<z.infer<typeof topic>, string> = {
  注销: '有最低在网期吗？提前注销是否收费，费用怎么算？',
  资费: '首次实付多少，优惠持续多久，到期怎么收费？',
  资格: '办理人、号码归属地和激活地区分别有哪些限制？',
  获客: '当前渠道允许发布哪些内容，哪些宣传口径已经核实？',
  网络: '常用地点的覆盖情况从哪里核实，是否有限速条件？',
  咨询: '客户集中问到的条款，能提供对应版本的书面说明吗？',
}
function checkPending(job: string) {
  if (list('revision').some((r) => r.job === job && r.status === '待确认'))
    throw Error('请先处理上次的调整建议。')
}
export async function propose(data: Record<string, unknown>, cfg: Config) {
  const revision = await prepareRevision(data, cfg)
  return transact(() => saveProposal(revision))
}

export function saveProposal(r: Revision) {
  checkPending(r.job)
  verify(r)
  return save('revision', r)
}

// The assistant stages the proposal with its turn. Manual feedback reuses the
// same calculation but is committed directly through the adjustment endpoint.
export async function prepareRevision(
  data: Record<string, unknown>,
  cfg: Config,
  assistant?: { previous?: Topic; reuse: boolean; main: string },
) {
  const job = read('job', id.parse(data.id)),
    plan = active(job)
  if (assistant && assistant.main !== plan.main)
    throw Error('任务政策已发生变化，请重新复盘。')
  checkPending(job.id)
  const feedback = z.string().trim().min(1).max(300).parse(data.feedback)
  const facts = currentFacts(job),
    spent = facts.spent,
    remaining = Math.max(0, facts.budget - spent)
  const counts = {
    报单: facts.reported,
    有效: facts.valid,
  }
  let key: Topic =
    assistant?.reuse && assistant.previous
      ? assistant.previous
      : feedbackTopic(feedback)
  if (cfg.online && !assistant?.reuse)
    key = z.object({ topic }).parse(
      await chat(
        cfg,
        '给营销任务复盘，只归类最优先处理的顾虑。返回 {"topic":"注销或资费或资格或网络或获客或咨询中的一个"}。',
        {
          反馈: feedback,
          关联登记: counts,
          ...(assistant?.previous ? { 上次反馈主题: assistant.previous } : {}),
        },
        undefined,
        'adjust',
      ),
    ).topic
  const subject = topics[key]
  let n = 0,
    budget = remaining
  const after = plan.actions.map((a) => {
    if (a.done) return a
    const step = n++
    if (key === '获客' && step < 2)
      return {
        ...a,
        cost: 0,
        ...(step === 0
          ? {
              title: '按渠道规则换一个发布时间，用已核实的办理条件制作问答海报',
              asset: '素材' as const,
            }
          : {
              title: '统计实际咨询量和常见问题，比较不同时段的反馈',
              asset: '答疑' as const,
            }),
      }
    const cost = Math.min(budget, cents(a.cost || 0))
    budget -= cost
    return {
      ...a,
      cost: cost / 100,
      ...(step === 0
        ? {
            title: '先向上游核实' + subject + '，核实前不作承诺',
            asset: '答疑' as const,
          }
        : step === 1
          ? {
              title: '按已确认条款讲解' + subject + '，记录仍有疑问的条款',
              asset: '须知' as const,
            }
          : !cost && /付费|买量|购买广告/.test(a.title)
            ? {
                title: '整理现有咨询，按已核实的条款答疑',
                asset: '答疑' as const,
              }
            : {}),
    }
  })
  const r: Revision = {
    id: randomUUID(),
    job: job.id,
    topic: key,
    source: assistant ? 'assistant' : 'manual',
    feedback: assistant
      ? (assistant.reuse ? '沿用上次反馈 · ' : '本次反馈 · ') + subject
      : feedback,
    before: plan.actions,
    after,
    facts,
    spent,
    remaining,
    reason:
      '优先处理' +
      subject +
      '。建议问上游「' +
      questions[key] +
      '」关联任务已报 ' +
      counts.报单 +
      ' 单，有效 ' +
      counts.有效 +
      ' 单。' +
      (plannedCents(after.filter((a) => !a.done)) <
      plannedCents(plan.actions.filter((a) => !a.done))
        ? '已按剩余预算缩减计划投入。'
        : '未增加计划投入。'),
    mode: assistant?.reuse
      ? '沿用任务反馈'
      : cfg.online
        ? cfg.llm.model
        : '本地规则',
    at: Date.now(),
    status: '待确认',
  }
  return r
}
function verify(r: Revision) {
  const job = read('job', r.job),
    plan = active(job)
  if (
    JSON.stringify(plan.actions) !== JSON.stringify(r.before) ||
    !sameFacts(r.facts, currentFacts(job))
  )
    throw Error('请按最新政策、任务进度、订单和支出重新调整。')
  return job
}
export function decide(data: Record<string, unknown>) {
  return transact(() => {
    const r = read('revision', id.parse(data.id))
    if (r.status !== '待确认') throw Error('此建议已处理。')
    if (z.boolean().parse(data.accept)) {
      const job = verify(r)
      job.plan!.actions = r.after
      save('job', job)
      r.status = '已应用'
    } else r.status = '已放弃'
    return save('revision', r).status
  })
}
export const dealSchema = z.object({
  demo: z.boolean(),
  offer: z.string().min(1),
  vendor: z.string().min(1),
  from: z.iso.date(),
  to: z.iso.date(),
  target: z.number().int().min(1).max(100000),
  expected: z.number().int().min(1).max(100000),
  bonus: z.number().int().min(1).max(10000000),
})
export async function negotiate(data: Record<string, unknown>, cfg: Config) {
  const s = dealSchema.parse(data)
  if (s.to < s.from || s.to > day()) throw Error('请核对统计日期。')
  const { orders, valid, settled, reversed } = summarize(
    { orders: list('order'), entries: [] },
    s,
  )
  const first = orders[0]
  if (!first || !valid) throw Error('请先选择有有效单的上游、政策版本和周期。')
  if (first.rate === null || orders.some((o) => o.rate !== first.rate))
    throw Error('佣金待补或约定不一致，请分开核对。')
  const t = tiers(s.expected, s.target, first.rate, s.bonus)
  const emphasis = cfg.online
    ? z.object({ priority: z.enum(['有效单', '结佣', '扣回']) }).parse(
        await chat(
          cfg,
          '根据代理的对账数据选择与上游谈阶梯加佣时优先讨论的依据，仅返回 {"priority":"有效单或结佣或扣回中的一个"}。',
          {
            有效单: valid,
            已结佣: settled,
            已扣回: reversed,
            门槛: s.target,
            预计: s.expected,
          },
          undefined,
          'negotiation',
        ),
      ).priority
    : reversed
      ? '扣回'
      : settled < valid
        ? '结佣'
        : '有效单'
  const lead = {
    有效单: '想按核验通过的单量谈下一周期的阶梯加佣。',
    结佣: '希望先对齐结佣进度，再谈达量后的加佣。',
    扣回: '建议先核清扣回对达标单量的影响，再确认阶梯方案。',
  }[emphasis]
  return {
    mode: cfg.online ? cfg.llm.model : '本地规则',
    text: [
      (s.demo ? '【模拟提案】' : '') + first.vendor + '，您好！' + lead,
      s.from +
        ' 至 ' +
        s.to +
        '，' +
        first.product +
        ' V' +
        first.revision +
        '，按报单日统计，代理登记有效 ' +
        valid +
        ' 单，已结佣 ' +
        settled +
        ' 单，已扣回 ' +
        reversed +
        ' 单，最终以上游核验为准。',
      '下一周期目标 ' +
        s.target +
        ' 个有效单，预计 ' +
        s.expected +
        ' 单。基础每单 ' +
        yuan(first.rate) +
        '，申请达标后每单增加 ' +
        yuan(s.bonus) +
        '。按预计单量，原方案 ' +
        yuan(t.ordinary) +
        '，达标全量 ' +
        yuan(t.all) +
        '，仅超额部分 ' +
        yuan(t.extra) +
        '。',
      '请确认周期起止、有效单认定及在网要求、全量或仅超额加佣、扣回条件、补差时间与结算日期。以上待双方确认。',
    ].join('\n'),
  }
}
