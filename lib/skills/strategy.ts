import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { comparison, label } from '../agent-policies'
import { progress } from '../agent-insights'
import { goal } from '../campaign-contract'
import { schedule } from '../agent'
import { priceText } from '../shared'
import { defineTool } from './types'
export const prompt =
  '“想推校园卡”“在北京卖卡”属于策划。筹划、补充卡种、地区或号码归属地时调用 generateCampaignPlan。focus 只摘取原话中的偏好。预算、周期、目标和渠道未说时由系统给默认预览。禁止推断办理条件或把群聊渠道当成卡种。'
export const tools = [
  defineTool(
    'getCampaignProgress',
    '查看任务进度',
    '查看当前任务完成进度、渠道和下一步。',
    z.strictObject({}),
    ({ done, job, context }) =>
      done(
        progress(job, context.index),
        job ? '只读取当前任务的动作与完成状态。' : '尚未打开任务。',
        job ? undefined : 'campaigns',
      ),
  ),
  defineTool(
    'generateCampaignPlan',
    '制定推广方案',
    '推卡、卖卡、策划、修改预览或补充目标时直接调用。只预览。',
    z.strictObject({ focus: z.string().max(60).optional() }),
    async (ctx, fields) => {
      const { done, reply, cfg, state, context: c, log } = ctx
      const query = ctx.policies(true, fields)
      const { matches, detail, g, question } = query
      if (question)
        return done(question, '先核实适用条件，已提供的推广信息会保留。')
      if (!matches.length) return ctx.noMatch(query)
      if (!reply.steps.some((s) => s.name === 'searchPolicies'))
        log(
          'searchPolicies',
          '限定' +
            (c.demo ? '示例' : '正式') +
            '政策，检查 ' +
            query.total +
            ' 款。',
        )
      log('checkEligibility', detail)
      const candidates = matches.slice(0, 5)
      ctx.bindPreview(candidates)
      let assumptions = query.assumptions
      if (matches.length > candidates.length)
        assumptions +=
          '共匹配 ' +
          matches.length +
          ' 款，先比较其中前 5 款。可在政策库另选。'
      const full = goal.parse({
        ...g,
        ids: candidates.map((o) => o.id),
        name: g.name?.trim() || g.city + ' · ' + g.kind + '推广',
        focus: g.focus || '',
      })
      if (candidates.length > 1) log('comparePolicies', comparison(candidates))
      const plan = await schedule(cfg, full, candidates)
      const main = candidates.find((o) => o.id === plan.main)!
      const alternative = candidates.find((o) => o.id !== plan.main)
      state.reference = { main: main.id, alt: alternative?.id }
      const extra = alternative
        ? '备选为' +
          label(alternative) +
          '，' +
          priceText(alternative.review.plan) +
          '。'
        : '只有一款匹配的政策。'
      state.preview = {
        goal: full,
        plan,
        token: randomUUID(),
        expires: Date.now() + 15 * 60_000,
        demo: !!c.demo,
      }
      reply.preview = state.preview
      return done(
        (assumptions ? assumptions + '\n' : '') +
          '建议主推' +
          label(main) +
          '，' +
          priceText(main.review.plan) +
          '。' +
          extra +
          '\n未安排付费投放。点击「确认创建」后才会建任务。',
        plan.why + '\n' + plan.concern,
      )
    },
  ),
]
