import { z } from 'zod'
import { comparison, label, summary } from '../agent-policies'
import { priceText } from '../shared'
import { defineTool } from './types'
export const prompt =
  '选品时优先核对政策与适用范围。仅在需要继续策划或核对时给查询工具传 inspect=true，查到结果后必须选择最终工具。'
const descriptions = {
  searchPolicies: ['查找政策', '按条件查找已确认的政策。'],
  getPolicyDetail: ['核对产品详情', '按版本核对资费、权益及办理条件。'],
  checkEligibility: ['检查适用条件', '按地区、业务、期限核对办理限制。'],
  comparePolicies: ['比较政策', '比较多款政策的付款压力、条件和权益。'],
}
export const tools = Object.entries(descriptions).map(
  ([name, [title, description]]) =>
    defineTool(
      name,
      title,
      description,
      z.strictObject({ inspect: z.boolean().optional() }),
      (ctx, fields) => {
        const query = ctx.policies()
        const { matches, detail } = query
        if (!matches.length) return ctx.noMatch(query)
        if (fields.inspect) {
          ctx.log(name, detail)
          return {
            result: {
              count: matches.length,
              policies: matches.slice(0, 5).map((o) => ({
                product: label(o),
                price: priceText(o.review.plan),
              })),
            },
          }
        }
        ctx.state.reference =
          matches.length === 1 ? { main: matches[0].id } : undefined
        const lines = matches.slice(0, 5).map(summary)
        const restriction =
          matches.some((o) => o.numberRegion) && !query.g.numberRegion
            ? '需核实原号码归属地。'
            : ''
        const output =
          name === 'comparePolicies'
            ? comparison(matches)
            : lines.join('\n') +
              (matches.length > 5
                ? '\n共 ' + matches.length + ' 款，仅显示前五款。'
                : '')
        return ctx.done(
          output +
            (name === 'checkEligibility'
              ? '\n' + restriction + '最终资格请按政策逐项核对。'
              : ''),
          detail,
        )
      },
    ),
)
