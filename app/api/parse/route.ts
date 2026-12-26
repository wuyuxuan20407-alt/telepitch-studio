import { createHmac, randomBytes } from 'node:crypto'
import { config, analyze } from '@/lib/services'
import { parsePolicy } from '@/lib/policy'
import { type Plan } from '@/lib/shared'
const secret = randomBytes(32)
const sign = (plan: Plan) =>
  createHmac('sha256', secret).update(JSON.stringify(plan)).digest('hex')
const problem = (error: string) => Response.json({ error }, { status: 422 })
export function GET() {
  const cfg = config()
  return Response.json({
    online: cfg.online,
    now: Date.now(),
    images: cfg.provider !== 'local' && !!cfg.image.key,
  })
}
export async function POST(req: Request) {
  const cfg = config()
  try {
    const body = await req.json()
    // Legacy clients may still parse text, but a v2 ticket has no revocable policy ID.
    if (body.action === 'render')
      return problem('请在政策库核对并确认当前版本，再进入创意工坊。')
    if (cfg.online && body.online !== true)
      return problem('请确认使用在线模型后重新提交。')
    const raw = body.text
    if (typeof raw !== 'string' || !raw.trim() || raw.length > 4500)
      return problem('请提交一份有效政策，最多 4500 字。')
    const review = parsePolicy(raw, await analyze(cfg, raw))
    if (!review.blocks.length && !review.issues.length)
      review.ticket = sign(review.plan)
    return Response.json(review)
  } catch {
    return problem(
      '文本模型未返回可核对的结果。请检查接口配置、原文或稍后重试，当前输入已保留。',
    )
  }
}
