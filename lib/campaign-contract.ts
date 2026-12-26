import { z } from 'zod'
import { channels, kinds, plannedCents, type Goal } from './work'
import { fraud, hype, privateTerms } from './policy'
const id = z.string().uuid()
const money = z.number().nonnegative().max(10000000).multipleOf(0.01)
export const goal = z.object({
  name: z.string().max(60),
  kind: z.enum(kinds),
  city: z.string().max(32),
  applyCity: z.string().trim().max(32).optional(),
  activationCity: z.string().trim().max(32).optional(),
  numberRegion: z.string().trim().max(32).optional(),
  group: z.number().int().min(0).max(1),
  channels: z.array(z.enum(channels)).max(channels.length),
  start: z.iso.date(),
  days: z.union([z.literal(3), z.literal(7)]),
  target: z.number().int().min(1).max(100000),
  budget: money,
  ids: z.array(id).max(5),
  focus: z.string().max(300),
})

// Both the manual launcher and the assistant enforce the same channel,
// spending, and public-language constraints before a task can become active.
export function checkedActions(g: Goal, actions: unknown) {
  const acts = z
    .array(
      z.object({
        title: z.string().trim().min(1).max(80),
        cost: money.default(0),
        channel: z.enum(channels),
        asset: z.enum(['素材', '须知', '答疑']),
      }),
    )
    .length(g.days)
    .parse(actions)
  if (plannedCents(acts) > Math.round(g.budget * 100))
    throw Error('计划投入超过可用预算，请调低投入。')
  if (
    acts.some(
      (a) =>
        fraud.test(a.title) ||
        hype.test(a.title) ||
        privateTerms.test(a.title) ||
        /自动群发|自动发布|承诺|保证/.test(a.title),
    )
  )
    throw Error('请移除返费、夸张承诺或内部结算内容。')
  if (acts.some((a) => !a.cost && /付费|买量|购买广告/.test(a.title)))
    throw Error('请先核实付费活动的投入或改用免费渠道。')
  if (acts.some((a) => !g.channels.includes(a.channel)))
    throw Error('请选择现有渠道。')
  return acts
}
