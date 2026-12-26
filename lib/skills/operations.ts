import { z } from 'zod'
import { calculate, sales } from '../agent-insights'
import { campaignMemory, feedbackTopic, recap } from '../campaign-memory'
import { prepareRevision } from '../changes'
import { valid } from '../storage'
import { defineTool } from './types'

export const prompt =
  '查询销售实绩或结佣情况用 getSalesSummary，按当前账本筛选。阶梯加佣、溢价谈判用 calculateCommissionTier，让利或保本测算用 calculatePromotionROI。缺少测算参数时仍调用对应工具核实，禁止将目标当成实绩。账本只读，结果仅供内部参考。复盘、回顾或查看反馈时用 reviewCampaign。用户明确要调整后续动作时才用 proposeAdjustment，不能应用建议。'

// Calculation inputs come from the agent's message and verified policy, never
// from model arguments. Ledger rows and settlement terms stay on the server.
function simulation(
  name: 'calculateCommissionTier' | 'calculatePromotionROI',
  title: string,
  description: string,
) {
  return defineTool(
    name,
    title,
    description,
    z.strictObject({}),
    async (ctx) => {
      const selected = ctx.ids.length === 1 ? [valid(ctx.ids[0])] : []
      return ctx.done(
        calculate(name, ctx.message, ctx.state, selected),
        '按明确的单量和金额试算，未写入收支。',
        'ledger',
      )
    },
  )
}

export const tools = [
  defineTool(
    'reviewCampaign',
    '复盘当前任务',
    '只读本任务的执行、反馈、已登记结果与剩余预算。',
    z.strictObject({}),
    ({ job, reply, done }) => {
      if (!job?.active) return done('请先打开执行中的任务。')
      const { review } = campaignMemory(job)
      reply.review = review
      return done(
        recap(review),
        '只汇总当前任务的完成记录、已保存作品、修订和手动账目。',
      )
    },
  ),
  defineTool(
    'proposeAdjustment',
    '预览剩余计划调整',
    '用户明确要求调整时，结合本任务反馈与支出准备差异。不会应用。',
    z.strictObject({}),
    async (ctx) => {
      const { job, reply, done, q } = ctx
      if (!job?.active || !job.plan) return done('请先打开执行中的任务。')
      const { review, previous } = campaignMemory(job)
      reply.review = review
      if (review.pending)
        return done(
          '已有建议待确认，请先核对。原计划未变。',
          '复用本任务的待确认版本，没有重复建建议。',
        )
      if (review.done === review.total)
        return done('所有动作均已完成，保留原执行记录。')
      const reuse =
        feedbackTopic(q) === '咨询' &&
        /沿用|之前|结合|上次|备注|重新调整|^(?:帮我|请)?调整剩余计划[!。]?$/.test(
          q,
        ) &&
        !/问|担心|顾虑|反映|咨询/.test(q)
      if (reuse && !previous)
        return done(
          '当前任务还没有可引用的反馈。请说说客户遇到什么问题，再让我调整剩余计划。',
        )
      if (ctx.message.length > 300) return done('请把反馈缩短到 300 字以内。')
      const revision = await prepareRevision(
        { id: job.id, feedback: ctx.message },
        ctx.cfg,
        { previous, reuse, main: job.plan.main },
      )
      if (JSON.stringify(revision.after) === JSON.stringify(revision.before))
        return done('原计划已覆盖这项反馈，无需重复调整。')
      ctx.stageRevision(revision)
      reply.review = campaignMemory(job, revision).review
      return done(
        (reuse ? '沿用本任务上次的「' + previous + '」反馈。' : '') +
          '已准备调整建议。核对差异并点击接受后，仅更新未完成的动作。',
        '已核对当前主推政策、完成记录、关联报单和实际推广支出，未改动账本。',
      )
    },
  ),
  defineTool(
    'getSalesSummary',
    '汇总销量和结佣',
    '按页面范围汇总销量、异常、收支和结佣。',
    z.strictObject({}),
    async (ctx) =>
      ctx.done(
        sales(ctx.context, ctx.job),
        '按当前数据范围、日期、任务和产品筛选汇总。未发送订单明细。',
        'ledger',
      ),
  ),
  simulation(
    'calculateCommissionTier',
    '试算阶梯加佣',
    '测算达标全量和超额加佣。',
  ),
  simulation(
    'calculatePromotionROI',
    '试算活动收益',
    '测算让利、活动成本、保本单量与收益。',
  ),
]
