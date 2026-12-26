import { randomUUID } from 'node:crypto'
import { loadSkills } from './skills'
import type { SkillContext, ToolResult } from './skills/types'
import { queryPolicies } from './skills/policy-query'
import {
  beginTurn,
  finishTurn,
  requestSchema,
  resolveContext,
} from './agent-session'
import type { AgentReply, AgentStep } from './assistant'
import type { Config, ModelEvent } from './providers'
import { privateTerms } from './policy'
import { runToolChat } from './tool-chat'
import { audiences, type Offer } from './work'
export { agentDecision } from './agent-session'

const instructions =
  '你是号卡代理的营销助手。按本轮需求选择工具，工作区数据由工具自动读取。禁止擅自执行操作、付费、记账或声称已经执行。只调用当前工具，不传额外参数。'
function protectedOperation(q: string, active: boolean, intent: string) {
  if (
    active &&
    /(?:确认|同意|接受|应用|执行|采纳|批准|放弃|拒绝|取消).{0,5}(?:建议|修订|更改|调整|修改)|^(?:确认|接受|同意|应用|执行|批准|放弃|拒绝|采纳)[!。]*$|(?:自动|不用确认|无需确认|直接|跳过确认).{0,5}(?:调整|修改|改计划|重排)/.test(
      q,
    )
  )
    return '请在调整建议卡核对差异后点击「接受调整」或「放弃建议」。输入确认不会改计划。'
  if (
    /^(?:直接|马上|现在|帮我|请|我已)?(?:确认|同意|执行|批准|提交|创建|开始)(?:执行|提交|创建|建任务|并创建|任务|计划|吧|了|方案|这个任务)*[！!。]*$|(?:直接|无需确认|不用确认|跳过确认|立即)(?:执行|确认|提交|启动|开跑)/.test(
      q,
    )
  )
    return '只有点击方案卡上的「确认创建」才会创建任务。请重新预览后再确认。'
  if (
    /(?:记|录|登记|添加|删|报|补|结算)(?:下|上|入|个|一笔|为|了|这|成|\d|[一二三四五六七八九十])+.*(?:账|单|笔|支出|到账)|(?:帮我|直接|自动|请|我要)(?:报单|记账|结佣|入账|登记)|修改账本|删除订单/.test(
      q,
    )
  )
    return '账本只支持手动录入。请到「销量与佣金」核实后操作。'
  if (
    /(?:直接付费|自动|无需确认|不用确认|跳过确认).{0,12}(?:图|海报)|群发|代发|自动发布|帮我发到/.test(
      q,
    )
  )
    return '请到创意工坊手动选择素材并确认生图。助手不会付费出图或代发。'
  if (
    !(
      active &&
      ['reviewCampaign', 'proposeAdjustment'].includes(intent) &&
      !/换绑|删除|停用|修改政策/.test(q)
    ) &&
    /(?:调整|修改|更改|重排|换绑|删除|停用).{0,8}(?:剩余|原计划|已有|执行中|现有|当前任务|政策)/.test(
      q,
    )
  )
    return '调整已有任务或政策需要在原页面核对并确认，助手没有修改权限。'
}
function localChoice(
  q: string,
  last: string | undefined,
  active: boolean,
): string {
  if (
    /先别|不想|不要|不需要|暂不|不用|别改|只看|仅看|只复盘|是否需要|调整记录|历史调整|上次调整/.test(
      q,
    ) &&
    /复盘|反馈|改计划|调整|重排/.test(q)
  )
    return 'reviewCampaign'
  if (
    active &&
    /(?:调整|重排|优化|修改|修订|更改|改一下).{0,10}(?:剩余|后续|未完成|接下来|计划|动作|安排)|(?:剩余|后续|未完成|接下来|反馈|计划|安排).{0,10}(?:怎么调|调整|优化|修改|重排)|改计划/.test(
      q,
    )
  )
    return 'proposeAdjustment'
  if (
    /复盘|执行反馈|回顾|上次反馈|之前的反馈|任务记忆|调整记录|剩余预算/.test(q)
  )
    return 'reviewCampaign'
  if (
    last === 'comparePortingCost' &&
    /原号码|归属地|合约|原运营商|违约金|关联业务|新增费用|原月|解约费/.test(q)
  )
    return last
  if (
    (last === 'calculatePromotionROI' || last === 'calculateCommissionTier') &&
    /(?:原单量|每单|预计|固定成本|结算率|基础佣金|门槛|有效单量|加佣|收益|结算比例).*\d|\d+(?:个)?有效单/.test(
      q,
    )
  )
    return last
  if (/海报|文案|创意|配图|生图|出图|张图/.test(q)) return 'prepareCreative'
  if (/加佣|阶梯|溢价|议价|佣金门槛/.test(q)) return 'calculateCommissionTier'
  if (/让利|回本|保本|净收益|活动成本|盈亏|投入产出|ROI/i.test(q))
    return 'calculatePromotionROI'
  if (
    /进度|完成了|完成多少|下一步|待办|当前任务|今日任务|今天做|任务渠道/.test(q)
  )
    return 'getCampaignProgress'
  if (
    /销量|账本|多少有效单|未结佣|已结佣|待结|实际收入|到账|报了|实收|报单|订单|卖了|统计|本月.*(?:单|佣金)|销售情况/.test(
      q,
    )
  )
    return 'getSalesSummary'
  if (/原月租|原月实付|解约费|携转.*(?:省|划算|比较|费用|成本)|换套餐/.test(q))
    return 'comparePortingCost'
  if (
    /策划|计划|方案|(?:改成|改为|改到|调整为).{0,5}(?:天|日|单|张|群|元|朋友圈|地推)|推广任务|建任务|想卖|卖出|卖\d+张|预算|投放|冲\d|要卖|\d+(?:个)?(?:有效单|天.*(?:张|单))|重算|重新预览/.test(
      q,
    )
  )
    return 'generateCampaignPlan'
  if (/对比|比较|区别|推荐|哪个|哪款|差异|选品/.test(q))
    return 'comparePolicies'
  if (/能不能办|适用|适合该地区|能办|限制|资格|办理地|能否办/.test(q))
    return 'checkEligibility'
  if (
    /多少钱|依据|注销|违约|网速|到期|怎么收|月租|年费|套餐外|合约|多少流量|多少分钟|首充/.test(
      q,
    )
  )
    return 'retrievePolicyEvidence'
  if (/详情|权益|当前政策|当前产品|这款|资费|办理条件|主推|备选/.test(q))
    return 'getPolicyDetail'
  if (/查找|可用|政策|哪些|有什么|查一下/.test(q)) return 'searchPolicies'
  if (
    last &&
    [
      'generateCampaignPlan',
      'calculateCommissionTier',
      'calculatePromotionROI',
      'comparePortingCost',
    ].includes(last)
  )
    return last
  if (/推广|(?:推|做|卖).{0,8}(?:卡|携转|携号转网)|怎么推|怎么卖|获客/.test(q))
    return 'generateCampaignPlan'
  if (/校园卡|携转|流量卡|政企卡|携号转网/.test(q)) return 'searchPolicies'
  return 'help'
}

export async function agentTurn(
  input: unknown,
  config: Config,
): Promise<AgentReply> {
  const { context: c, message, session: prior } = requestSchema.parse(input)
  const q = message.normalize('NFKC').replace(/\s/g, '')
  if (
    /(?:^|\D)(?:1\d{10}|\d{17}[\dxX])(?:\D|$)|(?:微信号|身份证号|联系电话|手机号|微信[:是为]|wxid|wechatid|vx[:是为])[:是为]?[a-zA-Z0-9_-]{5,}|[\w.+-]+@[\w.-]+\.\w+/i.test(
      [
        q,
        c.goal?.name,
        c.goal?.city,
        c.goal?.numberRegion,
        c.goal?.applyCity,
        c.goal?.activationCity,
        c.goal?.focus,
        c.scope?.vendor,
      ]
        .join('|')
        .normalize('NFKC')
        .replace(/[\s()\-]/g, ''),
    )
  )
    throw Error('请移除客户手机号、身份证、邮箱或微信号后再提问。')
  if (
    c.goal &&
    Object.values(c.goal).some(
      (v) =>
        typeof v === 'string' && privateTerms.test(v.replace(/有效单/g, '')),
    )
  )
    throw Error('请移除目标表单里的内部结算条款后再发送。')
  const current = resolveContext(c)
  const { session, state, previous, versions } = beginTurn(prior, current)
  const steps: AgentStep[] = []
  const reply: AgentReply = { session, steps, answer: '' }
  const events: ModelEvent[] = []
  const cfg: Config = {
    ...config,
    observe(e) {
      events.push(e)
      config.observe?.(e)
    },
  }
  const last = state.history.at(-1)?.tool
  const j = current.j
  const intent = localChoice(q, last, !!j?.active)
  const reviewing =
    intent === 'reviewCampaign' || intent === 'proposeAdjustment'
  const branch =
    protectedOperation(q, !!j?.active, intent) ||
    (reviewing && (!j?.active || c.scope || c.page === 'ledger')
      ? '请先打开一个已确认的推广任务，再复盘或调整剩余计划。'
      : '') ||
    (reviewing && privateTerms.test(q.replace(/有效单/g, ''))
      ? '请移除内部结算条款后再提交反馈。复盘会读取该任务的登记汇总。'
      : '') ||
    (!reviewing &&
    intent !== 'prepareCreative' &&
    j?.active &&
    /改成|改为|调低|调整|换绑|修改/.test(q)
      ? '请在执行页核对并确认计划调整。原计划保持不变。'
      : '')
  const { tools, prompt } = await loadSkills(c, intent, j?.active)
  let finalTool = 'help'
  let candidates: Offer[] = []
  let revision: import('./changes').Revision | undefined
  function log(name: string, detail: string, start: number) {
    const tool = tools.get(name)
    if (!tool) throw Error('工具未加载。')
    steps.push({ name, title: tool.title, detail, ms: Date.now() - start })
  }
  async function execute(name: string, args: unknown) {
    const tool = tools.get(name)
    if (!tool) throw Error('此页面未开放该工具。')
    const start = Date.now()
    finalTool = name
    function done(answer: string, detail = answer, link?: string): ToolResult {
      reply.answer = answer
      if (link) reply.link = link
      log(name, detail, start)
      return { stop: true, result: { completed: true } }
    }
    const ctx: SkillContext = {
      context: c,
      ids: current.ids,
      job: j,
      message,
      q,
      cfg,
      state,
      reply,
      done,
      log: (step, detail) => log(step, detail, start),
      policies: (planning, fields) =>
        queryPolicies(ctx, name, planning, fields),
      stageRevision: (r) => {
        if (
          name !== 'proposeAdjustment' ||
          intent !== name ||
          j?.id !== r.job ||
          revision
        )
          throw Error('无权提交该计划建议。')
        revision = r
      },
      bindPreview: (matches) => {
        candidates = matches
      },
      noMatch: ({ excluded, detail }) =>
        done(
          '当前' +
            (c.demo ? '示例' : '正式') +
            '范围没有匹配的已确认政策。' +
            (excluded.length ? '\n' + excluded.slice(0, 4).join('\n') : '') +
            '\n请调整条件，或到政策库录入并核对政策。',
          detail,
          'library',
        ),
    }
    return tool.execute(ctx, args)
  }
  if (branch) {
    reply.answer = branch
    log('help', '已拦截自动执行要求，未调用模型或写入业务记录。', Date.now())
  } else if (cfg.online) {
    const {
      group,
      kind,
      channels,
      city,
      target,
      start,
      budget,
      days,
      applyCity,
      activationCity,
      numberRegion,
    } = state.goal
    await runToolChat(
      cfg,
      instructions + '\n' + prompt,
      {
        page: c.page,
        audience: audiences[group ?? c.group],
        demo: c.demo,
        selected: current.ids.length,
        hasTask: !!j,
        recent: state.history.slice(-6),
        goal: {
          kind,
          channels,
          city,
          target,
          start,
          budget,
          days,
          applyCity,
          activationCity,
          numberRegion,
        },
        question: message
          .split(/([，,。；;\n])/)
          .map((part) =>
            privateTerms.test(part.replace(/有效单/g, ''))
              ? /加佣|阶梯/.test(part)
                ? '加佣试算参数'
                : /结算率|让利|结算比例/.test(part)
                  ? '活动试算参数'
                  : /已结佣|未结佣|到账|待结/.test(part)
                    ? '结佣汇总'
                    : '内部佣金条件'
              : part,
          )
          .join(''),
      },
      [...tools.values()].map((t) => t.spec),
      execute,
    )
  } else {
    await execute(tools.has(intent) ? intent : 'help', {})
  }
  if (!reply.answer) throw Error('工具没有给出可核实的结果，请重试。')
  // Re-issue a fresh click credential when the user only asked about a
  // policy or typed confirmation. Never extend the original expiry.
  if (
    previous &&
    !reply.preview &&
    previous.expires > Date.now() &&
    (/^(?:直接)?确认(?:创建|执行)?[!。]?$/.test(q) ||
      ([
        'getPolicyDetail',
        'retrievePolicyEvidence',
        'checkEligibility',
      ].includes(finalTool) &&
        !/改|换|重新|调整|取消|预算|目标|延期/.test(q)))
  ) {
    state.preview = { ...previous, token: randomUUID() }
    state.versions = versions
    state.reference = {
      main: previous.plan.main,
      alt: previous.goal.ids.find((id) => id !== previous.plan.main),
    }
    reply.preview = state.preview
    if (branch)
      reply.answer = '请核对下方方案并点击「确认创建」。输入确认不会创建任务。'
  }
  // No raw conversations, private settlement clauses or customer data are
  // persisted. The next request gets compact intent history and explicit slots.
  state.history = [
    ...state.history,
    { tool: finalTool, topic: tools.get(finalTool)!.title },
  ].slice(-6)
  if (state.facts?.tool !== finalTool) delete state.facts
  if (events.length) {
    const count = events.every((e) => e.total !== undefined)
      ? events.reduce((s, e) => s + e.total!, 0)
      : undefined
    reply.usage =
      cfg.llm.model +
      ' · ' +
      events.length +
      ' 次调用 · ' +
      (count === undefined ? '用量未知' : count + ' tokens') +
      ' · ' +
      events.reduce((s, e) => s + e.duration, 0) +
      ' ms'
  }
  finishTurn(session, state, candidates, revision)
  return reply
}
