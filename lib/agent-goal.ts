import { area, regionsIn } from './regions'
import { day } from './shared'
import { addDay, channels, kinds, type Goal } from './work'

// Normalize Chinese numerals only next to a unit or a quantity label.
// Keep phrases like "一周", "首付" and place names intact.
function digits(s: string) {
  return s
    .normalize('NFKC')
    .replace(/\s/g, '')
    .replace(/(?<=\d),(?=\d{3}(?!\d))/g, '')
    .replace(
      /(?<!\d)[零〇一二两三四五六七八九十百千万]+(?=天|日内|张|单|个有效单|元|块|预算|成本)|(?<=(?:预算|经费|推广费)(?:改成|改为|是|为|:)?)[零〇一二两三四五六七八九十百千万]+/g,
      (n) => {
        let total = 0,
          group = 0,
          digit = 0
        for (const c of n.replaceAll('两', '二').replaceAll('〇', '零')) {
          const value = '零一二三四五六七八九'.indexOf(c)
          if (value >= 0) digit = digit * 10 + value
          else if (c === '万') {
            total += (group + digit) * 10000
            group = digit = 0
          } else {
            group += (digit || 1) * (c === '十' ? 10 : c === '百' ? 100 : 1000)
            digit = 0
          }
        }
        return String(total + group + digit)
      },
    )
}

const channelWords: Record<string, string> = {
  新生微信群: '新生群',
  迎新群: '新生群',
  班级群: '微信群',
  业主群: '微信群',
  表白墙: '校园墙',
  地推: '线下地推',
  社群: '微信群',
}
const channelPattern = new RegExp(
  [...channels, ...Object.keys(channelWords)].join('|'),
  'g',
)
const excluded =
  /(?:不再?|不要|没有|没|取消|去掉|排除|移除|删掉|放弃|别|禁止|不用)(?:用|发|投|去|在|搞|做|走|选|考虑|想|要|推|上|通过|使用|再|做了|卖|推广){0,3}$/
// Remember opt-outs separately from the channels a user actually has.
export type ParsedGoal = Partial<Goal> & { excludedChannels?: string[] }
function updateChannels(text: string, goal: ParsedGoal) {
  const blocked = new Set(goal.excludedChannels)
  let end = 0,
    negative = false
  const selected = new Set(goal.channels)
  for (const match of text.matchAll(channelPattern)) {
    const before = text.slice(end, match.index)
    const channel = channelWords[match[0]] ?? match[0]
    end = match.index + match[0].length
    if (!/^(?:和|及|、|与|或|还有|以及|\+)$/.test(before))
      negative = excluded.test(before)
    if (
      negative ||
      /^(?:不做|不要了|不发|不考虑|不用了|去掉)/.test(text.slice(end))
    ) {
      selected.delete(channel)
      blocked.add(channel)
    } else {
      blocked.delete(channel)
      if (
        /(?:只|仅|换成|改成|改为|改用|换到|换为|改到)(?:用|做|走|在|发|推|保留|通过|使用|选)?$/.test(
          before,
        )
      )
        selected.clear()
      selected.add(channel)
    }
    goal.channels = [...selected]
  }
  if (blocked.size) goal.excludedChannels = [...blocked]
  else delete goal.excludedChannels
}

type Place = 'city' | 'applyCity' | 'activationCity' | 'numberRegion'
const locations = new RegExp(
  '(?:(?:' + area.source + ')(?:省|市|自治区)?){1,2}',
  'g',
)
function updateLocations(text: string, goal: Partial<Goal>) {
  const found: Partial<Record<Place, string[]>> = {}
  text = text.replace(/在京(?!津)/g, '在北京')
  for (const match of text.matchAll(locations)) {
    const before = text
      .slice(0, match.index)
      .replace(/(?:改成|改为|换成|来自|是在|是|为|在|:|的|属于)$/, '')
    const after = text.slice(match.index + match[0].length)
    if (/(?:不是|不在|排除|除了?)$/.test(text.slice(0, match.index))) continue
    // A product's name or its place of promotion cannot establish where
    // the customer's original number belongs.
    let field: Place = 'city'
    if (/(?:归属(?:地|地区)?|原号|本地网|手机号|号码)$/.test(before))
      field = 'numberRegion'
    else if (/激活(?:地|地区|城市)?$/.test(before)) field = 'activationCity'
    else if (/(?:办理|开卡|开户|受理)(?:地|地区|城市)?$/.test(before))
      field = 'applyCity'
    else if (
      /^(?:的)?(?:本地网|手机号码?|号码(?!归属)|号段|号(?!卡|码))/.test(after)
    )
      field = 'numberRegion'
    else if (/^激活(?!地)/.test(after)) field = 'activationCity'
    else if (/^(?:办理|开卡|受理)(?!地)/.test(after)) field = 'applyCity'
    else if (
      goal.city &&
      goal.kind === kinds[2] &&
      !goal.numberRegion &&
      /^(?:也是|也是在|是|也是属于|在)?$/.test(text.slice(0, match.index)) &&
      /^(?:的|本地)?[。!]?$/.test(after)
    )
      field = 'numberRegion'
    const values = (found[field] ??= [])
    values.push(...regionsIn(match[0]))
  }
  for (const field of Object.keys(found) as Place[]) {
    const places = [...new Set(found[field])]
    goal[field] = places.length === 1 ? places[0] : ''
  }
  if (/全国(?:推广|引流|获客)/.test(text)) goal.city = '全国'
  if (/归属地(?:不详|未知|不清楚|不确定)|外地号/.test(text))
    delete goal.numberRegion
}

function updateStart(text: string, goal: Partial<Goal>, today: string) {
  const explicit =
    text.match(/(20\d\d)[年./-](\d{1,2})[月./-](\d{1,2})/) ??
    text.match(/()(\d{1,2})月(\d{1,2})[号日]/)
  if (explicit) {
    const [, year, month, date] = explicit
    const start = [
      year || today.slice(0, 4),
      month.padStart(2, '0'),
      date.padStart(2, '0'),
    ].join('-')
    goal.start =
      Number.isFinite(Date.parse(start)) && addDay(start, 0) === start
        ? start
        : ''
  } else if (/昨天/.test(text)) goal.start = addDay(today, -1)
  else if (/后天/.test(text)) goal.start = addDay(today, 2)
  else if (/明天|明日/.test(text)) goal.start = addDay(today, 1)
  else if (/今天|今日/.test(text)) goal.start = today
  else if (/下周[一二三四五六日天]/.test(text)) {
    const weekday = '一二三四五六日'.indexOf(
      text.match(/下周(.)/)![1].replace('天', '日'),
    )
    goal.start = addDay(
      today,
      7 - ((new Date(today).getUTCDay() + 6) % 7) + weekday,
    )
  }
}

// A model may help select a priority in the user's own words. Numbers,
// locations, channels, audience and policy references are never copied from it.
const priorities: [RegExp, string][] = [
  [/(?:首次|首笔|一次性?).{0,5}(?:付|支出|缴|压力)|首充|首付/, '首次付款压力'],
  [/通用流量|大流量|流量(?!卡)/, '流量'],
  [/月租|月费/, '月租'],
  [/合约|解约|违约金/, '合约及解约成本'],
  [/注销|销户/, '注销条件'],
  [/激活条件/, '激活条件'],
]
function updateFocus(text: string, goal: Partial<Goal>, suggested: unknown) {
  const focus =
    suggested && typeof suggested === 'object' && 'focus' in suggested
      ? suggested.focus
      : null
  const fragment =
    typeof focus === 'string' && text.includes(focus) ? focus : ''
  const clauses = text.split(/[,。;、]/)
  const choices = priorities.filter(([re]) =>
    clauses.some(
      (clause) =>
        re.test(clause) &&
        !/(?:不考虑|不用考虑|不在意|无需考虑|无需优先)/.test(clause),
    ),
  )
  if (choices.length) {
    const selected = choices.find(([re]) => re.test(fragment)) || choices[0]
    goal.focus = '优先考虑' + selected[1]
  } else if (priorities.some(([re]) => re.test(text))) goal.focus = ''
}

export function parseGoal(
  message: string,
  previous: ParsedGoal,
  suggested: unknown = {},
  today = day(),
): ParsedGoal {
  const text = digits(message)
  const goal: ParsedGoal = { ...previous, start: previous.start ?? today }
  const types = [
    /校园卡|学生卡/,
    /流量卡|上网卡/,
    /携号转网|携转|携号转入|转网/,
    /政企卡|企业卡/,
  ]
  const selected = kinds.filter((_, i) => {
    const pos = text.search(types[i])
    return pos >= 0 && !excluded.test(text.slice(0, pos))
  })
  if (types.some((re) => re.test(text))) {
    goal.kind = selected.length === 1 ? selected[0] : undefined
    if (previous.kind && goal.kind !== previous.kind) delete goal.numberRegion
  }
  updateLocations(text, goal)
  updateChannels(text, goal)
  updateStart(text, goal, today)
  updateFocus(text, goal, suggested)

  const span = text.match(/(?<![第\d.])(-?\d+(?:\.\d+)?)(?:天|日内)/)
  if (span) goal.days = Number(span[1])
  else if (/(?:一|1|这)周|一个星期/.test(text)) goal.days = 7

  const quantity =
    text.match(
      /(?<![\d.])(-?\d+(?:\.\d+)?)(?:个)?(?:有效单|单(?!价)|张(?!图|海报|照片|图片))/,
    ) ??
    text.match(
      /(?:目标|卖出?|成交|出单|冲)(?:是|定为|改成|为|:|量|改为)?(\d+)(?![\d.元天日块个])/,
    )
  if (quantity) goal.target = Number(quantity[1])
  const amount =
    text.match(
      /(?:预算|经费|推广费|可花|愿意花|打算花|投入)(?:不超过|控制在|改成|设为|定为|改为|调整为|降到|降为|减少到|提高到|最多|上限|限|:|是|有|为|到|用|只|给|花|大概|约|共|先|¥){0,3}(-?\d+(?:\.\d+)?)(万)?(?![\d.天张单个])/,
    ) ??
    text.match(
      /(-?\d+(?:\.\d+)?)(万)?(?:元|块钱?)?(?:的)?(?:推广预算|营销预算|预算|推广费|经费)/,
    ) ??
    text.match(
      /^(?:改为|改成|降到|降为)?(-?\d+(?:\.\d+)?)(万)?(?:元|块钱?)[。!]?$/,
    )
  if (
    /预算[^\d,。]{0,8}\d+(?:元|块)?(?:还是|或|到|至|~|-)\d+|预算(?:待定|未知|没定|不确定|再说|不限|没想好)|(?:无|没(?:有)?)预算(?:上限|限制)/.test(
      text,
    )
  )
    delete goal.budget
  else if (amount) goal.budget = Number(amount[1]) * (amount[2] ? 10000 : 1)
  else if (
    /不花钱|不花一分钱|(?<![\d.])0成本|不投入|不花预算|没(?:有)?预算|无预算/.test(
      text,
    )
  )
    goal.budget = 0
  else if (
    /^\d+(?:\.\d+)?$/.test(text) &&
    !missingGoal(goal).length &&
    [goal.budget, goal.days, goal.target].filter((v) => v == null).length === 1
  ) {
    if (goal.budget == null) goal.budget = Number(text)
    else if (!goal.target) goal.target = Number(text)
    else if (!goal.days) goal.days = Number(text)
  }
  if (goal.days !== 3 && goal.days !== 7) delete goal.days
  if (!validTarget(goal.target)) delete goal.target
  if (!validBudget(goal.budget)) delete goal.budget
  return goal
}

const validTarget = (n?: number): n is number =>
  n != null && Number.isInteger(n) && n >= 1 && n <= 100000
const validBudget = (n?: number): n is number =>
  n != null &&
  Number.isFinite(n) &&
  n >= 0 &&
  n <= 10000000 &&
  Math.abs(n * 100 - Math.round(n * 100)) <= 1e-6

export function missingGoal(g: Partial<Goal>): string[] {
  const missing: string[] = []
  if (!g.kind || !kinds.includes(g.kind)) missing.push('业务类型')
  if (!g.city?.trim()) missing.push('推广地区')
  if (g.kind === kinds[2] && !g.numberRegion?.trim())
    missing.push('原号码归属地')

  if (g.start === '') missing.push('开始日期')
  return missing
}

export function planningQuestion(g: ParsedGoal, today = day()) {
  const missing = missingGoal(g)
  const questions: string[] = []
  if (missing.includes('业务类型'))
    questions.push('这次想推哪类卡？校园卡、流量卡、政企卡，还是携号转网？')
  if (missing.includes('推广地区')) questions.push('推广地区是哪个城市？')
  if (missing.includes('原号码归属地'))
    questions.push('原号码归属地是哪里？携转要单独核对号码所属的本地网。')
  if (missing.includes('开始日期') || (g.start && g.start < today))
    questions.push('准备哪天开始？需要用今天或之后的日期核对活动有效期。')
  return questions.join(' ')
}

// Resolve suggestions on a copy. They must neither become user-supplied
// constraints on the next turn nor affect sales, ROI or porting calculations.
export function previewSettings(g: ParsedGoal) {
  const defaults: string[] = []
  const useBudget = !validBudget(g.budget)
  const useDays = g.days !== 3 && g.days !== 7
  const useTarget = !validTarget(g.target)
  if (useBudget) defaults.push('0 预算')
  if (useDays) defaults.push('7 天')
  if (useTarget) defaults.push('目标 20 单')
  const chosen =
    g.channels?.filter(
      (c) => channels.includes(c) && !g.excludedChannels?.includes(c),
    ) ?? []
  const suggestion = chosen.length
    ? undefined
    : [
        '朋友圈',
        '微信群',
        '小红书',
        '抖音',
        '校园墙',
        '新生群',
        '线下地推',
      ].find((c) => !g.excludedChannels?.includes(c))
  return {
    budget: useBudget ? 0 : g.budget,
    target: useTarget ? 20 : g.target,
    days: useDays ? 7 : g.days,
    channels: suggestion ? [suggestion] : chosen,
    note: [
      defaults.length
        ? '已按默认 ' + defaults.join(' / ') + '生成，如需调整直接告诉我。'
        : '',
      suggestion ? '渠道先按' + suggestion + '安排，可以随时换。' : '',
    ]
      .filter(Boolean)
      .join(''),
  }
}
