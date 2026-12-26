import { parseGoal, planningQuestion, previewSettings } from '../agent-goal'
import { offerList } from '../storage'
import { kindOf } from '../work'
import { label, selectPolicies } from '../agent-policies'
import type { SkillContext, PolicyQuery } from './types'
export function queryPolicies(
  {
    context: c,
    ids,
    message,
    q,
    state,
  }: Pick<SkillContext, 'context' | 'ids' | 'message' | 'q' | 'state'>,
  name: string,
  planning = false,
  fields?: unknown,
): PolicyQuery {
  let g = parseGoal(message, state.goal, fields)
  let assumptions = ''
  const pool = offerList().filter(
    (o) => o.demo === c.demo && (!ids.length || ids.includes(o.id)),
  )
  const pointQuery =
    name === 'prepareCreative' ||
    name === 'retrievePolicyEvidence' ||
    name === 'getPolicyDetail' ||
    name === 'checkEligibility'
  const referenced =
    pointQuery &&
    state.reference &&
    !/对比|比较|另一款|年版|移动|联通|电信|广电/.test(q)
      ? /备选/.test(q)
        ? state.reference.alt
        : state.reference.main
      : undefined
  const selectedKinds = [...new Set(pool.map((o) => kindOf(o.review.plan)))]
  if (!g.kind && ids.length && selectedKinds.length === 1)
    g.kind = selectedKinds[0]
  const carriers = [...new Set(q.match(/移动|联通|电信|广电/g) ?? [])]
  const carrier =
    g.kind === '携号转网'
      ? q.match(/(?:转入|转到|转至)(?:中国)?(移动|联通|电信|广电)/)?.[1]
      : carriers.length === 1
        ? carriers[0]
        : undefined
  if (planning) {
    if (g.kind !== state.goal.kind || /不限运营商|运营商不限|都可以/.test(q))
      delete state.carrier
    if (carrier) state.carrier = carrier
    state.goal = g
    const question = planningQuestion(g)
    if (question) return stop(question)
    const { note, ...settings } = previewSettings(g)
    if (!settings.channels.length)
      return stop('你已排除全部可用渠道，暂不安排发布。')
    assumptions = note
    g = { ...g, ...settings }
  }
  const editions = [...new Set(q.match(/[一二两三四五六0-9]+年版/g) ?? [])]
  const edition =
    pointQuery && editions.length === 1
      ? editions[0]
          .replace(/^二/, '两')
          .replace(/^([1-6])/, (v) => '一两三四五六'[Number(v) - 1])
      : undefined
  const query = selectPolicies(
    pool.filter(
      (o) =>
        (!referenced || o.id === referenced) &&
        (!edition || label(o).includes(edition)),
    ),
    g,
    planning,
    planning ? state.carrier : carrier,
  )

  return { ...query, g, assumptions, total: pool.length, referenced }
  function stop(question: string): PolicyQuery {
    return {
      question,
      g,
      assumptions,
      total: pool.length,
      matches: [],
      excluded: [],
      detail: question,
    }
  }
}
