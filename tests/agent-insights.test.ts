import { test } from 'node:test'
import assert from 'node:assert/strict'
import { calculate } from '../lib/agent-insights'
import type { Conversation } from '../lib/agent-session'
import { parsePolicy } from '../lib/policy'
import { port, type Offer } from '../lib/work'

const state = (): Conversation => ({
  key: 'test',
  turn: 'test',
  goal: {},
  history: [],
})
const offer: Offer = {
  id: 'transfer',
  revision: 1,
  status: '已确认',
  at: 1,
  source: '电话转述',
  vendor: '示例',
  raw: port,
  excerpt: '',
  extra: '',
  review: parsePolicy(port),
  commission: '',
  terms: [],
  region: '北京',
  numberRegion: '北京',
  demo: true,
  checks: [],
}
const compare = (text: string, s = state()) =>
  calculate('comparePortingCost', text, s, [offer])
const facts =
  '原月实付69，原运营商北京联通，号码归属地北京，无合约，无关联业务，'
const yes = '确认原月实付全年不变，已核实全部新增费用'

test('E1 · 携转费用分别求和，明确含解约费总额不再重复相加', () => {
  assert.match(
    compare(facts + '无解约费，' + yes),
    /原套餐 ¥828，转入后含新增费用 ¥588.*¥-240/,
  )
  assert.match(
    compare(
      facts.replace('无关联业务', '关联业务已核实') +
        '解约费300，关联业务变更费20，其他费用30，' +
        yes,
    ),
    /¥938.*¥350.*¥110/,
  )
  assert.match(compare(facts + '解约费300，' + yes), /¥888.*¥60/)
  assert.match(
    compare(facts + '解约费300，新增费用50.25，' + yes),
    /¥938.25.*¥350.25.*¥110.25/,
  )
  assert.match(
    compare(facts + '解约费300，全部新增费用350，' + yes),
    /¥938.*¥350.*¥110/,
  )
  assert.match(
    compare(facts + '解约费300，全部新增费用200，' + yes),
    /低于已知分项/,
  )
})
test('E1 · 携转缺少依据时不判断，支持补充事实并撤销旧确认', () => {
  for (const input of [
    facts + yes,
    facts + '解约费0',
    facts + '解约费0，未确认原月实付全年不变，已核实全部新增费用',
    facts + '解约费0，新增费用未知，' + yes,
    facts.replace('无关联业务', '关联业务未核实') + '解约费0，' + yes,
    facts.replace('归属地北京', '归属地上海') + '解约费0，' + yes,
    facts.replace('原运营商北京联通', '原运营商移动') + '解约费0，' + yes,
  ]) {
    assert.doesNotMatch(compare(input), /试算 12 个月/, input)
  }
  const s = state()
  assert.match(compare(facts + '确认原月实付全年不变', s), /解约费/)
  assert.match(compare('解约费300，新增费用20，已核实全部新增费用', s), /¥908/)
  assert.doesNotMatch(compare('解约费改成0', s), /试算 12 个月/)
  assert.match(compare('已核实全部新增费用', s), /¥608/)
  assert.doesNotMatch(compare('解约费未知，' + yes, s), /试算 12 个月/)
})
test('E1 · 让利测算的原单量和预计有效单量独立，跟进时仅修改给出的字段', () => {
  const s = state()
  const roi = (q: string) => calculate('calculatePromotionROI', q, s, [])
  const original = '每单让利10元，原单量20，基础佣金50元，结算率100%，固定成本0'
  assert.match(roi(original), /请补充预计有效单量/)
  assert.match(
    roi(original + '，预计有效单30'),
    /按 30 单.*每单 ¥50[^]*预计净收益 ¥1,200.*需 25 单/,
  )
  assert.match(
    roi('结算率80%，预计单量40'),
    /按 40 单[^]*预计净收益 ¥1,200.*需 34 单/,
  )
  assert.match(roi('每单佣金10元'), /单笔贡献不为正/)
  assert.match(roi('每单佣金未知'), /请补充基础佣金/)
})
test('E1 · 阶梯加佣区分每单佣金、门槛、达标全量和超额部分', () => {
  const s = state()
  const tier = (q: string) => calculate('calculateCommissionTier', q, s, [])
  assert.match(tier('门槛50单，每单加佣金10元，预计60单'), /请补充基础佣金/)
  assert.match(
    tier('每单佣金330元'),
    /普通方案 ¥19,800，达标全量 ¥20,400，只加超额部分 ¥19,900/,
  )
  assert.match(
    tier('预计单量49'),
    /普通方案 ¥16,170，达标全量 ¥16,170，只加超额部分 ¥16,170/,
  )
})
