import test from 'node:test'
import assert from 'node:assert/strict'
import { loadSkills } from '../lib/skills'
import type { SkillContext } from '../lib/skills/types'
const home = { page: 'home', group: 0, demo: true }

test('Skill · 策划仅组合政策与策略，账本和创意不加载其它业务工具', async () => {
  const strategy = await loadSkills(home, 'generateCampaignPlan')
  assert.deepEqual(strategy.names, ['strategy', 'policy'])
  assert.ok(strategy.tools.has('searchPolicies'))
  const book = await loadSkills(
    { ...home, page: 'ledger' },
    'generateCampaignPlan',
  )
  assert.deepEqual(book.names, ['operations'])
  const art = await loadSkills({ ...home, page: 'studio' }, 'prepareCreative')
  assert.deepEqual(art.names, ['creative'])
  const sales = await loadSkills(
    { ...home, page: 'sales' },
    'retrievePolicyEvidence',
  )
  assert.ok(sales.names.includes('presales'))
  for (const loaded of [strategy, book, art, sales]) {
    assert.ok(loaded.prompt.length)
    for (const tool of loaded.tools.values()) {
      assert.equal(tool.spec.parameters.additionalProperties, false)
      assert.doesNotMatch(
        tool.name,
        /agentConfirm|artRender|^decide$|^ledger$|saveWork|rebind|^action$/,
      )
      await assert.rejects(tool.execute({} as SkillContext, { unsafe: true }), {
        name: 'ZodError',
      })
    }
  }
  assert.equal(
    (
      await loadSkills(
        { ...home, page: 'execute' },
        'generateCampaignPlan',
        true,
      )
    ).tools.has('generateCampaignPlan'),
    false,
  )
})
