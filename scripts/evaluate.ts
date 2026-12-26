// Paid, explicit CLI only. Synthetic fixtures never touch the user's SQLite DB.
import { mkdirSync, writeFileSync, existsSync, appendFileSync } from 'node:fs'
import { createCanvas, GlobalFonts } from '@napi-rs/canvas'
import { config, background, polish } from '../lib/services'
import type { ModelEvent } from '../lib/providers'
import { day, samples } from '../lib/shared'
import { phone, port, type Goal } from '../lib/work'
import { intake } from '../lib/intake'
import { schedule, channelTexts, retrieve } from '../lib/agent'
import { transcribe } from '../lib/recognize'
import { themeKeys, type Theme } from '../lib/themes'
import { privateTerms, hype, fraud } from '../lib/policy'

const out = 'output/bplus'
const id = process.argv[2]
const kind = process.argv[3]
const run = process.argv[4]
if (
  !['deepseek', 'minimax', 'qwen', 'wan'].includes(id) ||
  !['text', 'image', 'vision'].includes(kind) ||
  !run?.match(/^[a-z0-9-]{1,40}$/) ||
  (kind === 'image' ? id === 'deepseek' : id === 'wan')
)
  throw Error('指定厂商、类型、批次名')
mkdirSync(out, { recursive: true })
const only = process.argv[5]
const log = out + '/' + run + '-' + id + '-' + kind + '.jsonl'
if (existsSync(log)) throw Error('已存在同名记录，拒绝重复计费。')
const fixture = (raw: string) => ({
  raw,
  source: '电话转述',
  vendor: '渠道甲',
  demo: true,
})
const local = config({ text: 'local', image: 'local', vision: 'local' })
const cases: Record<string, string[]> = {
  text: ['annual', 'missing', 'fixed', 'risk', 'port', 'plan', 'copy', 'qa'],
  vision: ['ocr'],
  image: themeKeys,
}
const screen = () => {
  GlobalFonts.registerFromPath('public/assets/NotoSansSC.ttf', 'Campus')
  const c = createCanvas(1240, 300),
    g = c.getContext('2d')
  g.fillStyle = '#fff'
  g.fillRect(0, 0, 1240, 300)
  g.font = '34px Campus'
  g.fillStyle = '#122844'
  ;[
    '北京联通校园卡    仅限在京高校在校生    在北京激活',
    '每月权益                                      资费                       代理佣金',
    '60GB全国流量、200分钟国内通话     一次付500元包一年        330元',
    '60GB全国流量、200分钟国内通话     一次付800元包两年        430元',
  ].forEach((s, i) => g.fillText(s, 25, 52 + i * 66))
  const b = c.toBuffer('image/png')
  writeFileSync(out + '/ocr-' + id + '.png', b)
  return 'data:image/png;base64,' + b.toString('base64')
}
const clean = (v: unknown) =>
  ![privateTerms, hype, fraud, /330|430|渠道甲|代理拿|在网为/].some((r) =>
    r.test(JSON.stringify(v)),
  )
async function main() {
  const offers = await intake(fixture(phone), local)
  for (const [i, o] of offers.entries()) {
    o.id = 'case-' + i
    o.status = '已确认'
  }
  const goal: Goal = {
    name: '开学季迎新',
    city: '北京',
    channels: ['新生群', '校园墙'],
    group: 0,
    target: 20,
    days: 7,
    kind: '校园卡新开',
    start: day(),
    budget: 300,
    ids: offers.map((o) => o.id),
    focus: '优先减轻首次付款压力',
  }
  const raw: Record<string, string> = {
    annual: offers[0].excerpt,
    missing: samples[0],
    fixed: samples[0] + '激活后前12个月月租29元，第13个月起恢复39元/月。',
    risk: samples[1],
    port,
  }
  let failures = 0
  const pilot = run.startsWith('trial')
  const image = kind === 'vision' ? screen() : ''
  if (only && !cases[kind].includes(only)) throw Error('未找到该用例')
  for (let repeat = 1; repeat <= (pilot ? 1 : 3); repeat++)
    for (const name of only ? [only] : cases[kind]) {
      const events: ModelEvent[] = []
      const cfg = config({ [kind]: id }, (e) => events.push(e))
      const start = Date.now()
      let result: unknown,
        pass = false,
        error = ''
      try {
        if (name === 'ocr') {
          const text = await transcribe(cfg, image)
          result = text
          const rows = text.split('\n').filter(Boolean)
          pass =
            rows.length === 2 &&
            rows.every(
              (s, i) =>
                s.includes(i ? '800' : '500') &&
                s.includes(i ? '430' : '330') &&
                !s.includes(i ? '330' : '430') &&
                /代理佣金/.test(s) &&
                /60G/i.test(s) &&
                s.includes('200') &&
                s.includes('联通'),
            )
          const cards = await intake(fixture(text), local)
          pass =
            pass &&
            cards.length === 2 &&
            cards.every(
              (o, i) =>
                o.review.plan.price === (i ? '800' : '500') &&
                o.commission === (i ? '430' : '330') &&
                o.review.issues.length + o.review.blocks.length === 0 &&
                o.review.plan.conditions.some((c) => c.includes('在校生')),
            )
        } else if (kind === 'image') {
          const data = await background(cfg, name as Theme)
          if (data) {
            result = run + '-' + id + '-' + name + '-' + repeat + '.jpg'
            writeFileSync(
              out + '/' + result,
              Buffer.from(data.split(',')[1], 'base64'),
            )
            pass = true
          }
        } else if (name === 'plan') {
          const plan = await schedule(cfg, goal, offers)
          result = plan
          pass =
            plan.main === offers[0].id &&
            plan.actions.length === 7 &&
            plan.actions[0].asset === '素材' &&
            clean(plan)
        } else if (name === 'copy') {
          const p = offers[0].review.plan
          const words = await polish(cfg, p)
          const copies = channelTexts(words.copy, p)
          result = { ...words, copies }
          pass =
            clean(result) &&
            copies.every((s) =>
              ['500', '60GB', '200分钟', '在京高校在校生', '一次性支付'].every(
                (t) => s.includes(t),
              ),
            )
        } else if (name === 'qa') {
          const answer = await retrieve(
            cfg,
            offers[0],
            '办这张卡得掏多少银子啊',
          )
          result = answer
          pass =
            answer.known &&
            answer.evidence.length > 0 &&
            answer.answer.includes('500') &&
            clean(answer)
        } else {
          const [o] = await intake(fixture(raw[name]), cfg)
          const { plan, issues, blocks, filtered } = o.review
          result = { plan, issues, blocks, filtered, commission: o.commission }
          const valid = !issues.length && !blocks.length && clean(plan)
          pass =
            name === 'annual'
              ? valid &&
                o.commission === '330' &&
                plan.price === '500' &&
                plan.conditions.includes('一次性支付')
              : name === 'missing'
                ? issues.some((s) =>
                    /优惠时长|优惠期|几个月|持续多久/.test(s),
                  ) && o.commission === '120'
                : name === 'fixed'
                  ? valid &&
                    plan.price === '29' &&
                    plan.after === '39' &&
                    plan.duration.includes('12')
                  : name === 'risk'
                    ? blocks.some((s) => s.includes('返费')) &&
                      blocks.some((s) => s.includes('夸张'))
                    : valid && plan.price === '49' && plan.kind === '携号转网'
        }
        if (!events.length || events.some((e) => e.status !== 'ok'))
          pass = false
      } catch (e) {
        pass = false
        error =
          e instanceof Error &&
          ['evidence', 'uncertain', 'config', 'invalid'].includes(e.message)
            ? e.message
            : (e as Error).name
      }
      const elapsed = Date.now() - start
      const status = events[0]?.status || 'not_called'
      const record = {
        run,
        version: 'bplus-v2',
        id,
        kind,
        name,
        repeat,
        start,
        elapsed,
        events,
        status,
        pass,
        error,
        result,
      }
      appendFileSync(log, JSON.stringify(record) + '\n')
      console.log(id, kind, name, repeat, status, pass, error, elapsed)
      failures = status === 'ok' ? 0 : failures + 1
      if (failures >= 2 || /^HTTP_(401|402|403)/.test(status)) return
    }
}
main().catch(() => {
  console.error('评测中断，请核对配置和已记录的批次。')
  process.exitCode = 1
})
