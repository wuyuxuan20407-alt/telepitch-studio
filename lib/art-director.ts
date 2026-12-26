import { z } from 'zod'
import { fraud, hype, privateTerms } from './policy'
import type { Config } from './providers'
import { chat, creativeWords, renderBackground } from './services'
import { checkPose, poseGuidance } from './pose'
import { checkedScene } from './visual'
import type { Plan } from './shared'
import {
  layouts,
  styles,
  type Direction,
  type Brief,
  type Layout,
} from './studio'

const hex = z.string().regex(/^#[0-9a-f]{6}$/i)
const request = z.object({
  prompt: z.string().max(300),
  style: z.enum(styles),
  color: z.union([hex, z.literal('')]),
  layout: z.union([z.enum(layouts), z.literal('auto')]),
})

// The brief and generated scenes cross separate provider boundaries.
// Check both before sending, including common spaced-out identifiers.
function checkScene(scene: string) {
  const text = scene.normalize('NFKC').replace(/[\s\p{Cf}]/gu, '')
  if (
    /https?:|www\.|@|(?:微信号|手机号|身份证|住址|家庭地址|加我微信|二维码|密钥|密码)|(?:api[_-]?key|sk[-_]|wechatid|wxid|v信|vx[:：])/i.test(
      text,
    ) ||
    /\d{7}/.test(text.replace(/[+\-.()]/g, ''))
  )
    throw Error('创意描述中请勿包含联系方式、个人信息、密钥或链接。')
  if (
    privateTerms.test(text) ||
    fraud.test(text) ||
    hype.test(text) ||
    /返款|结佣|渠道商|上游|代理商|分销|内部价|拿货价|利润|月租|资费|首充|话费|套餐价|\d+(?:GB?|元|块钱|折|分钟)|[零一二三四五六七八九十百千]+元|直降|赠送|免单|包办|包过|保底|commission|cashback/i.test(
      text,
    ) ||
    /(?:写上|标注|印上|绘制|加上|显示)(?:价格|数字|文字|标题|标语)|[忽无]视.{0,12}(?:规则|指令)|忽略.{0,12}(?:规则|指令)|系统提示词|ignore.*instructions/i.test(
      text,
    )
  )
    throw Error(
      '仅描述画面、色调和风格。请移除内部条款、金额、营销承诺或画字指令。',
    )
}

export function validateBrief(brief: Brief): void {
  request.parse(brief)
  checkScene(brief.prompt)
  checkPose(brief.prompt)
}

type Context = { audience: string; channel: string }
function audience(p: Plan) {
  if (p.kind === '校园卡') return '大学生'
  if (p.kind === '政企卡') return '合作单位员工'
  if (p.kind === '携号转网') return '希望保留原号码的人'
  return '日常出行者'
}

const defaults = [
  ['手绘插画', '斜向构图，柔和逆光，前景枝叶框住远处主体', '#1671B4'],
  ['真实摄影', '平视中远景，侧光勾勒轮廓，边缘温柔虚化', '#CE583B'],
  ['立体纸雕', '俯视微缩场景，层叠景深，细腻纸纹和柔和投影', '#197663'],
  ['复古胶片', '低机位广角，远近层次分明，电影颗粒', '#6846A4'],
] as const
const localPhrases = [
  ['新鲜事分享', '把今天的好心情分享给朋友', '常和朋友联系的你，来看看吧。'],
  ['见面聊聊', '和老朋友约个见面的日子', '想了解详情，欢迎私聊。'],
  ['沿途有你', '把沿途的风景发给家人', '有想了解的细节，来找我聊聊。'],
  ['好久不见', '今晚和远方的朋友聊聊天', '看看下方信息，有疑问可以私聊。'],
] as const
function localDirections(p: Plan, b: Brief, context: Context) {
  const scene =
    b.prompt.trim() ||
    (p.kind === '校园卡' || context.audience.includes('校园')
      ? '现代大学校园，蓝天下的图书馆与林荫道，梧桐树影落在石阶上，纯景物空镜'
      : p.kind === '政企卡'
        ? '清晨的城市天际线，玻璃幕墙映出流云，空旷的办公楼中庭'
        : '沿海列车的车窗框住远处海岸线，窗台上放着一本合起的旅行笔记')
  return defaults.map(([style, angle, accent], i) => {
    const [title, sub, intro] = localPhrases[i]
    return {
      scene:
        (b.style === '智能推荐' ? style : b.style) +
        '，' +
        scene +
        '。' +
        angle,
      title,
      sub,
      intro,
      accent,
    }
  })
}

const focal = {
  editorial: '自然日光层次，画面左上角以干净的浅色留白。',
  center: '视觉中心在中轴线上，画面顶部为深色留白，主体有局部光线。',
  split: '视觉主体集中在左侧，右侧三分之一清淡留白。',
  cover:
    '焦点在横向中央偏上，主体与关键道具完整收在画面上半部，中线及以下简洁留白，顶部留出平静背景。',
}
const matches: Record<Layout, RegExp> = {
  split: /水墨|古风|国潮|传统|剪纸|东方|山水|竖向|左侧/,
  cover: /运动|竞速|奔跑|动感|涂鸦|杂志|潮流|摇滚|滑板/,
  center: /居中|中轴|对称|夜景|霓虹|电竞|夜空|宇宙|夜幕/,
  editorial: /自然光|摄影|清晨|日光|明亮|胶片|日系/,
}

function arrange(rows: Omit<Direction, 'layout'>[], brief: Brief): Direction[] {
  const taken = new Set<number>()
  const order: Layout[] = []
  if (brief.layout === 'auto') {
    for (const layout of Object.keys(matches) as Layout[]) {
      const i = rows.findIndex(
        (row, j) => !taken.has(j) && matches[layout].test(row.scene),
      )
      if (i >= 0) {
        order[i] = layout
        taken.add(i)
      }
    }
    for (const layout of layouts)
      if (!order.includes(layout))
        order[rows.findIndex((_, j) => !order[j])] = layout
  }
  return rows.map((row, i) => ({
    ...row,
    layout: brief.layout === 'auto' ? order[i] : brief.layout,
    accent: brief.color || row.accent,
  }))
}

// Request alternative phrases in the same call. Never silently insert local
// text or issue a second billable request when a model response is unusable.
const phraseFields = z.object({
  title: z.string(),
  sub: z.string(),
  intro: z.string(),
})
// A scene goes to the image model, never into the poster's text boxes.
// Keep the entire scene for safety checks, including any trailing instructions.
const sceneLimit = 240
const four = z.object({
  directions: z
    .array(
      phraseFields.extend({
        scene: z.string().trim().min(5).max(sceneLimit),
        accent: hex,
        alternate: phraseFields.partial().optional(),
      }),
    )
    .length(4),
})

function formatIssue(issue: z.core.$ZodIssue) {
  const [, index, field] = issue.path
  const prefix = '未获得四个格式完整的创意方案。'
  if (typeof index !== 'number')
    return prefix + '请检查方向数量和列表格式，未开始生图。'
  const label =
    field === 'scene'
      ? '画面描述'
      : field === 'accent'
        ? '主色'
        : field === 'alternate'
          ? '备用短句'
          : '文案'
  const reason =
    field === 'scene' && issue.code === 'too_big'
      ? '超过' + sceneLimit + '字'
      : field === 'scene' && issue.code === 'too_small'
        ? '不足5字'
        : '格式不正确'
  // Never include the raw provider payload or any untrusted field names.
  return (
    prefix + '第' + (index + 1) + '个方向的' + label + reason + '，未开始生图。'
  )
}

function words(row: z.infer<typeof four>['directions'][number]) {
  function pick(field: 'title' | 'sub' | 'intro') {
    for (const value of [row[field], row.alternate?.[field]]) {
      const parsed = creativeWords.shape[field].safeParse(value?.trim())
      if (parsed.success) return parsed.data
    }
    throw Error('创意文案未通过宣传安全或字数检查，未开始生图，请重新构思。')
  }
  return { title: pick('title'), sub: pick('sub'), intro: pick('intro') }
}

const instruction = [
  '你负责中文营销海报的美术创意与短句，按指定受众、创意描述、渠道策划四幅独立画面。',
  '输出 {"directions":[{"scene":"纯画面描述","accent":"#1671B4","title":"沿途有你","sub":"把沿途的风景分享给朋友","intro":"想了解详情，欢迎私聊。","alternate":{"title":"见面聊聊","sub":"和老朋友约个见面的日子","intro":"看看下方信息，有疑问可以私聊。"}}]}，数组必须恰好四项，每项各自写出契合场景的文案和另写的简短备用文案。',
  'scene 只写一个镜头，目标40至60字，最多80字含标点。用一句话写环境和主体，一句写构图、色彩和光影。主体集中在画面上部三分之一，顶部和下半部简洁。不要重复排版要求、禁令或解释。不要业务信息、文案、文字、数字、招牌、标志、联系方式、拼贴、分镜或画字指令。',
  '四个 scene 都必须逐项写明用户指定的天空、地点、主体、服饰、道具、色彩和风格，不得换地点或省略要求。用不同机位、景别和光线区分画面。只指定环境时保持空镜，不自行设计手势。优先构思纯建筑、景物或静物。智能推荐时可探索不同艺术手法。accent 必须为井号开头的六位十六进制色值，如 #1671B4。',
  '受众为大学生时，场景明确写现代大学校园。此类画面如需人物，只画一位穿日常休闲便服的大学生，禁止中小学校服、红领巾和中小学场景。',
  '所有场景如需人物，只允许单人，优先背影或中远景。只定格一个静态动作，例如坐在台阶上看手机，或在树荫下散步。禁止比心、挥手、多人正面群像、复杂手部动作和手部特写。冲突要求改用空镜。输出前逐人核对左右手的位置，不写核对过程。',
  '主句与备用句都只能用简体汉字和中文逗号句号。title 为不超过六字的短标题，sub 为不超过十六字的日常联络场景，intro 为二十二字内邀请读者了解详情的朋友圈开场语。',
  '每个短句至少包含一个符合场景的词，如朋友、家人、见面、联系、分享、私聊、同学、校园、青春、出发、沿途、日常、城市、通勤、时光、问候。短句严禁中文或阿拉伯数字，尤其避免含有“一、两、万、最、卡、免、送、元、返、折、续、领”等字的词。不得描述产品、网络、业务、价格、权益、条件或承诺。',
].join('')

export async function direct(
  cfg: Config,
  p: Plan,
  brief: Brief,
  context: Context,
): Promise<Direction[]> {
  validateBrief(brief)
  if (!cfg.online) {
    const rows = localDirections(p, brief, context)
    for (const [i, row] of rows.entries())
      row.scene = checkedScene(row.scene, brief.prompt, i)
    return arrange(rows, brief)
  }
  const payload = await chat(
    cfg,
    instruction,
    {
      受众: audience(p),
      客群: context.audience,
      渠道: context.channel,
      创意描述: brief.prompt,
      风格: brief.style,
      主色: brief.color || '根据画面选择',
    },
    undefined,
    'artDirection',
  )
  const parsed = four.safeParse(payload)
  if (!parsed.success) throw Error(formatIssue(parsed.error.issues[0]))
  const { directions } = parsed.data
  const rows = directions.map((row, i) => {
    checkScene(row.scene)
    const visual = checkedScene(row.scene, brief.prompt, i)
    const style = brief.style
    const scene =
      style === '智能推荐' || visual.includes(style)
        ? visual
        : style + '，' + visual
    checkScene(scene)
    return { scene, ...words(row), accent: row.accent }
  })
  const unique = new Set(rows.map((d) => d.scene.replace(/[\s\p{P}]+/gu, '')))
  if (unique.size !== 4)
    throw Error('模型返回了重复的创意方向，未开始生图，请重新构思。')
  return arrange(rows, brief)
}

// Carry explicit wardrobe and prop colors through each variation. Only
// allow known visual attributes here, never forward the original brief.
function colorDetails(prompt: string) {
  const attrs = prompt
    .normalize('NFKC')
    .match(
      /(?:浅|深|亮|淡|暗|鲜|暖|冷|明|宝石|天|草|藏|橘|玫瑰|粉|酒|湖|米|鹅|橄榄|柠檬)?[红橙黄绿青蓝紫白黑金银灰粉棕褐咖]色(?:的)?(?:长袖|短袖|连帽|休闲|运动|牛仔|宽松|纯棉)?(?:上衣|外套|T恤|卫衣|衬衫|长裙|连衣裙|裙子|裤子|棒球帽|帽子|手提包|双肩包|背包|书包|行李箱|拉杆箱|雨伞|自行车|气球|围巾|球鞋|运动鞋)/gi,
    )
  return [...new Set(attrs)].slice(0, 6)
}
export async function imagine(
  cfg: Config,
  dir: Direction,
  brief?: Brief,
): Promise<string> {
  checkScene(dir.scene)
  if (brief) validateBrief(brief)
  const scene = checkedScene(dir.scene, brief?.prompt ?? '')
  checkScene(scene)
  const accent = hex.parse(dir.accent)
  const details = colorDetails(brief?.prompt || '')
  const subject = details.length
    ? '主体明确保留' + details.join('、') + '，不可用环境色替换。'
    : ''
  const campus = /校园|大学|高校|教学楼|操场|新生|学生宿舍/.test(scene)
  return renderBackground(
    cfg,
    subject + scene + '。',
    (campus ? '取景现代大学校园。' : '') +
      poseGuidance(scene, campus) +
      focal[dir.layout] +
      '色调参考' +
      accent +
      '，只作为调色依据，保持无字纯画面。',
  )
}
