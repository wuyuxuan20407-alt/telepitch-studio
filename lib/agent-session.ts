import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { saveProposal, type Revision } from './changes'
import { checkedActions, goal } from './campaign-contract'
import type { AgentPreview, AssistantContext } from './assistant'
import type { ParsedGoal } from './agent-goal'
import { day } from './shared'
import {
  discardStage,
  read,
  save,
  stage,
  staged,
  transact,
  valid,
} from './storage'
import { addDay, fit, type Goal, type Job, type Offer } from './work'

const id = z.string().uuid()
const filter = z.string().trim().max(100).optional()
const contextSchema = z.strictObject({
  page: z.enum([
    'home',
    'campaigns',
    'new',
    'library',
    'edit',
    'review',
    'execute',
    'studio',
    'sales',
    'ledger',
  ]),
  group: goal.shape.group,
  demo: z.boolean().default(false),
  ids: z.array(id).max(5).optional(),
  job: id.optional(),
  index: z.number().int().min(0).max(6).optional(),
  goal: goal.partial().optional(),
  scope: z
    .strictObject({
      demo: z.boolean(),
      from: z.iso.date(),
      to: z.iso.date(),
      vendor: filter,
      offer: filter,
      job: filter,
    })
    .optional(),
})
export const requestSchema = z.object({
  message: z.string().trim().min(1).max(600),
  session: id.optional(),
  context: contextSchema,
})
export function resolveContext(c: AssistantContext) {
  const j = c.job ? read('job', c.job) : undefined
  const scope = c.scope
  if (
    (scope &&
      (c.page !== 'ledger' ||
        scope.demo !== c.demo ||
        scope.from > scope.to ||
        scope.to > day())) ||
    (c.page === 'ledger' && !scope) ||
    (c.goal && c.page !== 'new') ||
    (j && (j.demo !== c.demo || j.goal.group !== c.group)) ||
    (c.index !== undefined && !j?.plan?.actions[c.index]) ||
    (scope?.job && read('job', id.parse(scope.job)).demo !== c.demo)
  )
    throw Error('当前页面和数据范围不一致，请刷新后重试。')
  const ids = [...new Set(c.ids ?? c.goal?.ids ?? [])]
  if (j?.active && j.plan) {
    if (ids.some((k) => k !== j.plan!.main))
      throw Error('任务绑定的政策已变化，请重新打开。')
    if (!ids.length) ids.push(j.plan.main)
  }
  for (const k of ids)
    if (read('offer', k).demo !== c.demo)
      throw Error('示例与正式政策请分开使用。')
  const initial: Partial<Goal> = { ...c.goal, ids, group: c.group }
  // A new binding, goal, page or scope may never inherit the previous intent.
  const key = JSON.stringify([c, ids, j?.at, j?.plan?.main])
  return { j, ids, initial, key }
}

export type Conversation = {
  key: string
  turn: string
  goal: ParsedGoal
  history: { tool: string; topic: string }[]
  preview?: AgentPreview
  versions?: { id: string; revision: number; at: number }[]
  facts?: Record<string, string>
  carrier?: string
  reference?: { main: string; alt?: string }
}
const ttl = 30 * 60_000
const cacheKey = (id: string) => 'assistant:' + id
function replace(id: string, value: Conversation) {
  discardStage(cacheKey(id))
  stage(cacheKey(id), value, ttl)
}
// Claim the turn before any network I/O. A new message immediately retires
// an earlier preview even when the subsequent model call fails.
export function beginTurn(
  session: string | undefined,
  current: ReturnType<typeof resolveContext>,
) {
  const key = session || randomUUID()
  return transact(() => {
    const prev = session ? staged<Conversation>(cacheKey(session)) : undefined
    if (prev && prev.key !== current.key)
      throw Error('会话范围已变化，请开启新对话。')
    const state: Conversation = {
      key: current.key,
      turn: randomUUID(),
      goal: prev?.goal ?? current.initial,
      history: prev?.history ?? [],
      facts: prev?.facts,
      carrier: prev?.carrier,
      reference: prev?.reference,
    }
    replace(key, state)
    return {
      session: key,
      state,
      previous: prev?.preview,
      versions: prev?.versions,
    }
  })
}
function recheck(p: AgentPreview, versions: Conversation['versions']) {
  const g = goal.parse(p.goal)
  if (Date.now() >= p.expires || g.start < day())
    throw Error('方案或开始日已过期，请重新分析。')
  if (
    !g.ids.includes(p.plan.main) ||
    !g.name.trim() ||
    !g.city.trim() ||
    !g.channels.length ||
    !versions ||
    versions.length !== g.ids.length ||
    (g.kind === '携号转网' && !g.numberRegion?.trim())
  )
    throw Error('目标或候选政策不完整，请重新分析。')
  for (const id of g.ids) {
    const o = valid(id)
    if (
      o.demo !== p.demo ||
      !versions.some(
        (v) => v.id === id && v.revision === o.revision && v.at === o.at,
      ) ||
      fit(o, g, Date.now())
    )
      throw Error('候选政策已变化或不适用，请重新分析。')
  }
  const a = checkedActions(g, p.plan.actions)
  return p.plan.actions.map((item, i) => {
    if (
      item.date !== addDay(g.start, i) ||
      item.done ||
      item.note ||
      (item.offer && item.offer !== p.plan.main)
    )
      throw Error('逐日安排已失效，请重新分析。')
    return { ...item, ...a[i], offer: p.plan.main }
  })
}
export function finishTurn(
  session: string,
  state: Conversation,
  offers: Offer[],
  proposal?: Revision,
) {
  transact(() => {
    if (staged<Conversation>(cacheKey(session)).turn !== state.turn)
      throw Error('已有更新的问题，请以最新结果为准。')
    if (state.preview) {
      if (offers.length)
        state.versions = offers.map(({ id, revision, at }) => ({
          id,
          revision,
          at,
        }))
      recheck(state.preview, state.versions)
    }
    if (proposal) saveProposal(proposal)
    replace(session, state)
  })
}

const decision = z.strictObject({
  op: z.enum(['agentCancel', 'agentConfirm']),
  token: id,
  session: id,
  models: z.unknown().optional(),
  online: z.boolean().optional(),
})
// Separate, non-tool endpoint. Never merge a client or model supplied plan.
export function agentDecision(data: unknown) {
  const { op, session, token } = decision.parse(data)
  return transact(() => {
    const state = staged<Conversation>(cacheKey(session))
    const p = state.preview
    if (!p || p.token !== token)
      throw Error('方案已更新或取消，请核对最新方案。')
    if (op === 'agentCancel') {
      replace(session, { ...state, preview: undefined, versions: undefined })
      return true
    }
    const actions = recheck(p, state.versions)
    const job: Job = {
      id: randomUUID(),
      at: Date.now(),
      goal: p.goal,
      active: true,
      demo: p.demo,
      offerHistory: [p.plan.main],
      plan: { ...p.plan, actions },
    }
    save('job', job)
    discardStage(cacheKey(session))
    return job.id
  })
}
