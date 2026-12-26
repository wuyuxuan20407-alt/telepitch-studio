import { z } from 'zod'
import { retrieve } from '../agent'
import { calculate } from '../agent-insights'
import { label } from '../agent-policies'
import { valid } from '../storage'
import { defineTool } from './types'

export const prompt =
  '问具体卡的资费、权益、限制和风险用 retrievePolicyEvidence，按选中的已确认版本答疑。比较原套餐和携转首年费用用 comparePortingCost，缺费用时继续核实。不得承诺一定能携转、一定省钱，或将内部结算用作对客优惠。'

export const tools = [
  defineTool(
    'retrievePolicyEvidence',
    '查找条款依据',
    '回答具体产品的资费、注销等售前问题，缺少证据则提示核实。',
    z.strictObject({}),
    async (ctx) => {
      const query = ctx.policies()
      const { matches, detail, referenced } = query
      if (!matches.length) return ctx.noMatch(query)
      if (matches.length !== 1)
        return ctx.done(
          '找到 ' +
            matches.length +
            ' 款政策，请先在售前助手选定一个版本，再核实具体条款。',
          detail,
          'sales',
        )

      const offer = matches[0]
      const answer = await retrieve(ctx.cfg, offer, ctx.message)
      // The policy could have been retired or updated during inference.
      const fresh = valid(offer.id)
      if (fresh.at !== offer.at || fresh.revision !== offer.revision)
        throw Error('政策已变化，请重新核对。')
      if (!referenced) ctx.state.reference = { main: offer.id }
      return ctx.done(
        label(offer) + '\n' + answer.answer,
        answer.evidence.join('\n') || '该版本缺少足够依据，不能据此承诺。',
        'sales',
      )
    },
  ),
  defineTool(
    'comparePortingCost',
    '测算携转费用',
    '比较原套餐与携转后的首年费用，缺项时追问。',
    z.strictObject({}),
    async (ctx) =>
      ctx.done(
        calculate(
          'comparePortingCost',
          ctx.message,
          ctx.state,
          ctx.policies().matches,
        ),
        '原号码归属地、费用和关联合约需逐项核实。',
        'sales',
      ),
  ),
]
