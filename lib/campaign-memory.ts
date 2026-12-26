import type { CampaignReview } from './assistant'
import type { Job } from './work'
import type { Revision } from './changes'
import { planningFacts } from './ledger'
import { list, read } from './storage'

export const topics = {
  注销: '提前注销、合约期和违约金',
  资费: '首次付款、优惠期和到期费用',
  资格: '号码归属地和办理资格',
  网络: '实际使用地区的网络体验',
  获客: '渠道触达和咨询不足',
  咨询: '集中咨询的问题和未核实条件',
}
export type Topic = keyof typeof topics

export function feedbackTopic(input: string): Topic {
  if (/注销|违约|合约|销户/.test(input)) return '注销'
  if (
    /没[有几]?[人啥]|无人|没人|获客|触达|没.{0,3}咨询|咨询.{0,3}[少低]|转化|冷清/.test(
      input,
    )
  )
    return '获客'
  if (/费用|钱|资费|贵|价格|月租|年费|首充|优惠期/.test(input)) return '资费'
  if (/资格|归属|办理|激活地/.test(input)) return '资格'
  if (/网络|网速|信号|覆盖|限速/.test(input)) return '网络'
  return '咨询'
}

export function currentFacts(job: Job) {
  return planningFacts(job, { orders: list('order'), entries: list('entry') })
}

// Rebuild from authoritative task records. A chat session is never a source
// of completed actions, orders, costs, or a transcript for subsequent prompts.
export function campaignMemory(bound: Job, pending?: Revision) {
  const job = read('job', bound.id)
  if (
    !job.active ||
    !job.plan ||
    job.demo !== bound.demo ||
    job.plan.main !== bound.plan?.main ||
    job.at !== bound.at
  )
    throw Error('任务版本已变化，请重新打开任务。')
  const { actions, main } = job.plan
  const history = list('revision').filter((r) => r.job === job.id)
  if (pending) history.unshift(pending)
  const current = history.filter((r) => r.facts?.offer === main)
  const facts = currentFacts(job)
  const notes = actions
    .filter((a) => a.note.trim() && (!a.offer || a.offer === main))
    .map((a) => ({
      date: a.date,
      channel: a.channel,
      topic: feedbackTopic(a.note),
    }))
  const last = current[0]
  const previous = last
    ? (last.topic ?? feedbackTopic(last.feedback))
    : notes.at(-1)?.topic
  const review: CampaignReview = {
    job: job.id,
    done: actions.filter((a) => a.done).length,
    total: actions.length,
    target: job.goal.target,
    reported: facts.reported,
    valid: facts.valid,
    budget: facts.budget,
    spent: facts.spent,
    remaining: Math.max(0, facts.budget - facts.spent),
    artworks: list('artwork').filter(
      (a) => a.task === job.id && a.demo === job.demo,
    ).length,
    notes,
    history: current.slice(0, 6).map((r) => ({
      topic: r.topic ?? feedbackTopic(r.feedback),
      status: r.status,
      at: r.at,
    })),
    pending: history.find((r) => r.status === '待确认')?.id,
  }
  return { review, previous }
}

export function recap(r: CampaignReview) {
  const recent = r.history[0]
  return [
    '已完成 ' +
      r.done +
      '/' +
      r.total +
      ' 项，登记有效单 ' +
      r.valid +
      ' 单，目标 ' +
      r.target +
      ' 单。',
    r.reported === 0
      ? '还没有关联报单，暂时无法判断推广效果。'
      : r.valid >= r.target
        ? '登记有效单已达目标，建议先核实结佣情况。'
        : '距离目标还差 ' + (r.target - r.valid) + ' 个有效单。',
    r.spent > r.budget ? '实际推广支出已超预算，后续不再安排新增投入。' : '',
    recent
      ? '上次调整涉及「' + recent.topic + '」，' + recent.status + '。'
      : r.notes.length
        ? '最近的动作备注涉及「' + r.notes.at(-1)!.topic + '」。'
        : '',
    r.pending
      ? '有一份建议待核对，未更改原计划。'
      : r.done === r.total
        ? '全部动作已完成。'
        : '如需调整，请告诉我遇到的问题和想调整的剩余安排。',
  ]
    .filter(Boolean)
    .join('\n')
}
