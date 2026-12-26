import { z } from 'zod'
import type { AssistantContext } from '../assistant'
import { defineTool, type SkillModule, type SkillTool } from './types'

// Only this server-owned registry can add capabilities to an assistant request.
// The model sees the loaded schemas, never a module path or an API dispatcher.
const loaders = {
  policy: () => import('./policy'),
  strategy: () => import('./strategy'),
  creative: () => import('./creative'),
  presales: () => import('./presales'),
  operations: () => import('./operations'),
} satisfies Record<string, () => Promise<SkillModule>>
export type Skill = keyof typeof loaders
const allowed: Record<Skill, string[]> = {
  policy: [
    'searchPolicies',
    'comparePolicies',
    'checkEligibility',
    'getPolicyDetail',
  ],
  strategy: ['generateCampaignPlan', 'getCampaignProgress'],
  creative: ['prepareCreative'],
  presales: ['retrievePolicyEvidence', 'comparePortingCost'],
  operations: [
    'reviewCampaign',
    'proposeAdjustment',
    'getSalesSummary',
    'calculateCommissionTier',
    'calculatePromotionROI',
  ],
}
const help = defineTool(
  'help',
  '说明操作范围',
  '无法判断意图时说明可用操作。',
  z.strictObject({}),
  ({ done }) =>
    done(
      '我可以查政策、核对条款、试算收益和预览推广计划。打开任务后还可以准备海报、复盘效果或预览调整。',
      '查看当前工作区支持的操作。',
    ),
)
export async function loadSkills(
  c: AssistantContext,
  intent: string,
  active = false,
) {
  const selected = new Set<Skill>()
  const canPlan =
    ['home', 'library', 'campaigns', 'new'].includes(c.page) && !active
  if (c.scope || c.page === 'ledger') selected.add('operations')
  else {
    const match = (Object.keys(allowed) as Skill[]).find((key) =>
      allowed[key].includes(intent),
    )
    if (match) selected.add(match)
    if (match === 'strategy' || match === 'presales' || !match)
      selected.add('policy')
    if (!match) {
      if (canPlan || c.job) selected.add('strategy')
      if (c.page === 'sales') selected.add('presales')
      if (c.page === 'studio') selected.add('creative')
    }
  }
  const names = [...selected]
  const modules = await Promise.all(names.map((name) => loaders[name]()))
  const tools = new Map<string, SkillTool>([['help', help]])
  modules.forEach((mod, i) => {
    for (const tool of mod.tools) {
      if (!allowed[names[i]].includes(tool.name) || tools.has(tool.name))
        throw Error('业务工具注册异常。')
      if (tool.name === 'generateCampaignPlan' && !canPlan) continue
      if (tool.name === 'reviewCampaign' || tool.name === 'proposeAdjustment') {
        if (!active || !c.job || c.scope || c.page === 'ledger') continue
        // Reading a recap never opens the proposal tool, even if the model requests it.
        if (tool.name === 'proposeAdjustment' && intent !== tool.name) continue
      }
      tools.set(tool.name, tool)
    }
  })
  return { names, tools, prompt: modules.map((m) => m.prompt).join('\n') }
}
