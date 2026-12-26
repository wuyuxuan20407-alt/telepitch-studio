import { z } from 'zod'
import { day } from '../shared'
import { fraud, hype, privateTerms } from '../policy'
import { channels, formatOf, formats, fit, remainingGoal } from '../work'
import { initialBrief, styles, type Brief } from '../studio'
import { createCreativeDraft } from '../studio-server'
import { themes, type Theme } from '../themes'
import { visualTerms } from '../visual'
import { checkPose } from '../pose'
import { defineTool } from './types'

export const prompt =
  '用户需要文案、海报、配图时调用 prepareCreative，只准备文案和创意方案。付费生图另由代理在工坊确认。'

const scenes = {
  campus:
    '现代大学校园，阳光穿过梧桐树，图书馆外的石阶与草坪映着斑驳树影，纯景物空镜',
  tech: '蓝调夜幕中的城市，光轨穿过玻璃建筑，远处灯光闪烁',
  business: '清晨的办公楼与玻璃幕墙，晨光穿过空旷的连廊，地面映出建筑轮廓',
}
// Extract visual directions only. Never forward a whole user turn, job notes,
// tariff, contact details or a policy excerpt as the image prompt.
function visualBrief(q: string, theme: Theme): Brief {
  // Check before extracting details, so dropping nonvisual phrases cannot
  // silently turn an impossible gesture into a valid request.
  checkPose(q)
  const description = q.match(
    /(?:画面|背景|创意描述|场景)(?:想要|用|要|为|是|换成|改成|[:：])+([^;；。\n]+)/,
  )?.[1]
  const hints = q.match(
    /赛博朋克|蒸汽波|水彩|水墨|胶片|像素风|霓虹|动漫风|日系|暖色调|冷色调|[蓝绿红紫粉橙黄黑白]色/g,
  )
  const visuals = description ? [description] : visualTerms(q)
  const prompt = [
    ...new Set([
      ...(hints ?? []),
      ...(visuals.length ? visuals : [scenes[theme]]),
    ]),
  ].join('，')
  const style =
    styles.find((s) => q.includes(s.replace(/ /g, ''))) ??
    (/手绘|插画/.test(q)
      ? '手绘插画'
      : /摄影|写实/.test(q)
        ? '真实摄影'
        : /胶片/.test(q)
          ? '复古胶片'
          : /国潮/.test(q)
            ? '国潮中国风'
            : initialBrief.style)
  return {
    ...initialBrief,
    style,
    prompt,
    color: q.match(/#[0-9a-f]{6}(?![0-9a-f])/i)?.[0] || '',
    layout: /居中/.test(q)
      ? 'center'
      : /杂志/.test(q)
        ? 'editorial'
        : /竖题/.test(q)
          ? 'split'
          : /动感封面/.test(q)
            ? 'cover'
            : 'auto',
  }
}

export const tools = [
  defineTool(
    'prepareCreative',
    '准备创意',
    '为当前任务的素材动作或唯一已确认政策生成渠道文案、预设推荐与四个创意方向。不会生图。',
    z.strictObject({}),
    async (ctx) => {
      const { job, context, q, done, state } = ctx
      if (privateTerms.test(q) || fraud.test(q) || hype.test(q))
        return done(
          '请移除内部佣金、返费或营销承诺，海报和文案只使用已核实的公开条款。',
        )
      const query = ctx.policies()
      if (!query.matches.length) return ctx.noMatch(query)
      if (query.matches.length !== 1)
        return done(
          '请先在政策库选择一款要推广的政策。',
          '有多款可选政策。',
          'library',
        )
      const o = query.matches[0]
      const requested = channels.filter((c) => q.includes(c))
      if (requested.length > 1)
        return done('每份简报对应一个渠道，请先选一个渠道。')
      let channel = requested[0] || state.goal.channels?.[0] || '朋友圈'
      let index: number | undefined
      if (job) {
        if (
          !job.active ||
          !job.plan ||
          job.plan.main !== o.id ||
          fit(o, remainingGoal(job), Date.now())
        )
          return done(
            '请先核对任务状态和主推政策。',
            '未使用过期或已换绑的任务。',
            'campaigns',
          )
        const match = q.match(/第([一二三四五六七\d]+)[天项]/)?.[1]
        const requestedIndex = match
          ? /^\d+$/.test(match)
            ? Number(match) - 1
            : '一二三四五六七'.indexOf(match)
          : undefined
        if (
          requestedIndex !== undefined &&
          context.index !== undefined &&
          requestedIndex !== context.index
        )
          return done('当前打开的是另一个任务动作，请先切到对应日期。')
        const possible = job.plan.actions.flatMap((a, i) =>
          !a.done &&
          a.asset === '素材' &&
          (!a.offer || a.offer === o.id) &&
          (!requested.length ||
            a.channel === channel ||
            formats[formatOf(a.channel)] === channel)
            ? [i]
            : [],
        )
        const actions = job.plan.actions
        index =
          context.index ??
          requestedIndex ??
          possible.find((i) => actions[i].date === day()) ??
          possible[0]
        if (!possible.includes(index))
          return done(
            '没有匹配的待办素材，请在任务中选择一个未完成的素材动作。',
            '只为匹配的渠道准备素材。',
            'execute',
          )
        channel = actions[index].channel
      }
      const kind = o.review.plan.kind
      const theme = /科技/.test(q)
        ? 'tech'
        : /商务/.test(q)
          ? 'business'
          : /校园青春/.test(q) || kind === '校园卡'
            ? 'campus'
            : kind === '流量卡'
              ? 'tech'
              : 'business'
      const brief = visualBrief(q, theme)
      ctx.reply.creative = await createCreativeDraft(o, ctx.cfg, {
        job: job?.id,
        index,
        channel,
        format: formats[formatOf(channel)],
        theme,
        brief,
        group: context.group,
      })
      state.reference = { main: o.id }
      return done(
        '已准备' +
          channel +
          '文案和四个画面方向，推荐「' +
          themes[theme].name +
          '」。尚未生图。',
        '按已确认政策 V' + o.revision + ' 组装公开条款，简报保留 15 分钟。',
      )
    },
  ),
]
