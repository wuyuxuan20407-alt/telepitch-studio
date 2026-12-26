import { area } from './regions'

// One partition shared by the public tariff parser and the internal ledger.
// Never promote a number just because it occurs in a clause containing 元.
export const privateTerms =
  /代理(?:商|拿|每单|价|费|奖励|结算|可得|收益|利润|\d)|给代理|上游给|佣金|返佣|提成|酬金|渠道(?:编码|奖励|结算|编号|费)|在网结算|结算|分润|佣钱|返点|渠道价|提点|有效单|扣回|渠道代号|店员奖励|内部编码|激活奖/
const internal = (s: string) =>
  privateTerms.test(s) || /激活满.*在网|代理|上游|^渠道/.test(s)
const customer =
  /\d+(?:G|分钟)|月租|年费|总价|到期|合约|签约|首充|预存|违约|销户|退订|注销|办理地|激活地|仅限|截至|截止|活动|有效至|20\d\d[-年./]\d/

// Do not split a list of permitted cities or a choice of two amounts.
const startsWithCity = new RegExp('^(?:' + area.source + ')')
const endsWithCity = new RegExp('(?:' + area.source + ')(?:省|市)?$')
export function policyClauses(raw: string, marked: string[] = []) {
  const parts: string[] = []
  const ignored: string[] = []
  const pieces = raw
    // Keep stand-alone bracketed notes separate from the enclosing condition.
    .replace(/\(([^()]+)\)/g, (m: string, inner: string) =>
      internal(inner) ? ',' + inner + ',' : m,
    )
    .replace(/(流量|分钟|通用|定向|专属)(?:和|及|含)(?=\d)/g, '$1，')
    .replace(/(元)(?=到期|原价|原月租|恢复|次月起)/g, '$1，')
    .split(/[，,。！!；;\n+]/)
    .flatMap((s) => {
      const clauses: string[] = []
      for (const item of s.split('、')) {
        const last = clauses.at(-1) || ''
        if (
          (startsWithCity.test(item) && endsWithCity.test(last)) ||
          (/^\d+(?:\.\d+)?元/.test(item) && last.endsWith('元'))
        )
          clauses[clauses.length - 1] += '、' + item
        else clauses.push(item)
      }
      return clauses
    })
    .flatMap((s) =>
      s.split(
        /(?<!无|需|激活|激活需|首月)(?=激活需首充|需首充|首充\d|代理佣金|渠道佣金|返佣|仅限)/,
      ),
    )
    .filter(Boolean)
  for (const s of pieces) {
    if (internal(s) || marked.includes(s)) ignored.push(s)
    else parts.push(s)
  }
  return { parts, ignored, mixed: ignored.some((s) => customer.test(s)) }
}

// A rate must describe the agent's income for one order. Being an internal
// clause alone is insufficient: deductions and channel IDs are internal too.
export const commissionLabel =
  /佣金|返佣|代理(?:拿|每单|可得|奖励)|提成|酬金|给代理|渠道(?:结算价|费|奖励)|返点|分润|佣钱/

export function agentFee(terms: string[], issues: string[]) {
  const amounts = new Set<string>()
  let unclear = false
  for (const term of terms) {
    if (!commissionLabel.test(term)) {
      if (
        !/扣回|扣除/.test(term) &&
        (/\d(?:元|块|%|‰)|[￥¥]\d/.test(term) ||
          (/渠道价|代理(?:价|费|结算|收益|利润)|提点|店员奖励|激活奖/.test(
            term,
          ) &&
            /[元块￥¥%‰]|\d$/.test(term)))
      )
        unclear = true
      continue
    }
    const values = [...term.matchAll(/(\d+(?:\.\d+)?)(?:元|块)/g)]
    if (
      /\d(?:\.\d+)?(?:或|到|至|[-~、/])\d|[负-]\d+(?:\.\d+)?(?:元|块)|分档|阶梯|[%‰]|百分之|\d个?点/.test(
        term,
      ) ||
      (values.length &&
        (customer.test(term) ||
          /扣回|扣除|客户|用户|收取|缴纳|合计|总计|\d+(?:单|张)/.test(term)))
    )
      unclear = true
    for (const m of values) {
      if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(m[1]) || Number(m[1]) > 10000000)
        unclear = true
      amounts.add(m[1])
    }
    // A duration is not money. Keep an unpriced commission unknown.
    if (
      !values.length &&
      /\d|[元块￥¥]/.test(
        term.replace(/\d+(?:天|工作日|日|号|周|小时|个?月|年)/g, ''),
      )
    )
      unclear = true
  }
  if (unclear || amounts.size > 1) {
    issues.push(
      '请核实款项归属及每个有效单的佣金，按元写明唯一金额，最多两位小数。多档金额请逐款分开。',
    )
    return ''
  }
  return [...amounts][0] || ''
}
