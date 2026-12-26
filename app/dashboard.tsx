'use client'
import { useState } from 'react'
import {
  ArrowRight,
  CalendarDays,
  Check,
  ChevronRight,
  ChevronLeft,
  Plus,
  ClipboardCheck,
  MessagesSquare,
  Images,
  NotebookPen,
  ScanText,
  ListChecks,
  Layers3,
  ArrowLeftRight,
  CalendarCheck,
  FileCheck2,
  Clock3,
  type LucideIcon,
} from 'lucide-react'
import { day, priceText } from '@/lib/shared'
import {
  addDay,
  dateLabel,
  offerName,
  stateOf,
  isPort,
  type Offer,
  type Job,
} from '@/lib/work'
import { useWork, useAssistantBindings, type Nav } from './workspace'
import { Monthly } from './books'
import { DemoLink } from './demo-link'

const weekday = (d: string) => '日一二三四五六'[new Date(d).getUTCDay()]
const dateCN = (d: string) =>
  Number(d.slice(5, 7)) + '月' + Number(d.slice(-2)) + '日'
export const artwork = (kind?: string) =>
  kind === '携号转网' || kind === '政企卡新开'
    ? '/assets/business.webp'
    : kind === '流量卡新开'
      ? '/assets/tech.webp'
      : '/assets/campus.png'
export function Sim({ offer }: { offer: Offer }) {
  const carrier = offer.review.plan.carrier
  return (
    <svg
      viewBox="0 0 40 44"
      className="sim"
      aria-hidden
      style={{
        color: carrier.includes('联通')
          ? '#ec6354'
          : carrier.includes('电信')
            ? '#3c66df'
            : carrier.includes('移动')
              ? '#c27828'
              : '#92a1b9',
      }}
    >
      <path
        d="M8 2h17l11 11v23q0 6-6 6H8q-5 0-5-6V8q0-6 5-6Z"
        fill="currentColor"
      />
      <path d="M25 2v7q0 4 4 4h7" fill="#fff" opacity=".36" />
      <rect
        x="10"
        y="19"
        width="19"
        height="15"
        rx="3.5"
        fill="#fff"
        opacity=".95"
      />
      <path
        d="M16 19v5h7v-5m0 5 0 5h6m-13-5v5h-6m6 5v-5m7 5v-5m-13-5h6m7 0h6"
        stroke="currentColor"
        strokeWidth="1.2"
        fill="none"
      />
    </svg>
  )
}
export function jobLink(j: Job): Nav {
  return { page: j.plan ? (j.active ? 'execute' : 'review') : 'new', job: j.id }
}

function Spotlight({ items }: { items: Job[] }) {
  const { go, policies, group, now } = useWork()
  const [page, move] = useState(0)
  const job = items[items.length ? page % items.length : 0],
    g = job?.goal
  const complete = job?.plan?.actions.filter((a) => a.done).length || 0
  const paused = job?.active && !policies.some((o) => o.id === job.plan?.main)
  const title = job
    ? g.name || '未命名营销任务'
    : policies.length
      ? '准备下一场推广'
      : '从一份政策开始'
  return (
    <section className="spotlight panel">
      <img
        className={'panorama ' + (!g || g.kind === '校园卡新开' ? '' : 'other')}
        src={artwork(g?.kind || (group ? '携号转网' : ''))}
        alt=""
      />
      <div className="spotText">
        <div className="spotKicker">
          <i />
          {paused
            ? '需更新政策'
            : job?.active
              ? g.start > day(now)
                ? '即将开始'
                : '推广进行中'
              : job?.plan
                ? '待确认方案'
                : job
                  ? '推广草稿'
                  : '营销策划'}
          {job?.demo && <span>示例</span>}
        </div>
        <h2 title={title}>{title}</h2>
        {g ? (
          <div className="spotMeta">
            <span>
              {dateLabel(g.start)} – {dateLabel(addDay(g.start, g.days - 1))}
            </span>
            <span>{g.channels.join('、') || '渠道待选'}</span>
          </div>
        ) : (
          <p>
            {policies.length
              ? '选好套餐和渠道，安排推广日程。'
              : '粘贴上游通知、记录电话要点或上传政策截图。'}
          </p>
        )}
        {job?.active && (
          <div className="meter">
            <span>
              {complete} / {g.days} 项完成
            </span>
            <progress max={g.days} value={complete} />
          </div>
        )}
        <button
          className="primary"
          onClick={() =>
            go(
              job
                ? jobLink(job)
                : { page: policies.length ? 'library' : 'edit' },
            )
          }
        >
          {paused
            ? '重新绑定政策'
            : job?.active
              ? '查看推广计划'
              : job?.plan
                ? '确认方案'
                : job
                  ? '继续编辑'
                  : policies.length
                    ? '去政策库选品'
                    : '录入首份政策'}
          <ArrowRight />
        </button>
      </div>
      {items.length > 1 && (
        <div className="slideNav">
          <button
            aria-label="上个推广"
            onClick={() => move((page + items.length - 1) % items.length)}
          >
            <ChevronLeft />
          </button>
          {(page % items.length) + 1} / {items.length}
          <button
            aria-label="下个推广"
            onClick={() => move((page + 1) % items.length)}
          >
            <ChevronRight />
          </button>
        </div>
      )}
    </section>
  )
}
function Agenda() {
  const { jobs, space, now, visit, go, open, policies } = useWork()
  const today = day(now)
  const [focus, setFocus] = useState('')
  const date = focus || today
  const start = addDay(date, -(new Date(date).getUTCDay() + 6) % 7)
  const todo = jobs.flatMap((j) =>
    j.active ? j.plan!.actions.map((a, index) => ({ a, index, j })) : [],
  )
  const items = todo.filter((t) => t.a.date === date)
  const pending = space.offers.filter((o) =>
    ['待核对', '需复核'].includes(stateOf(o, now)),
  )
  const done = items.filter((t) => t.a.done).length
  const next = todo
    .filter((t) => !t.a.done && t.a.date > date)
    .sort((a, b) => a.a.date.localeCompare(b.a.date))[0]
  const previous = todo
    .filter((t) => !t.a.done && t.a.date < date)
    .sort((a, b) => b.a.date.localeCompare(a.a.date))[0]
  const entries = items.length + (date === today ? pending.length : 0)
  return (
    <section className="panel agenda">
      <div className="spread">
        <h2>推广日程</h2>
        <div className="weekNav">
          <button
            className="backToday"
            onClick={() => setFocus('')}
            disabled={date === today}
          >
            今天
          </button>
          <button
            aria-label="上一周"
            onClick={() => setFocus(addDay(date, -7))}
          >
            <ChevronLeft />
          </button>
          <b>
            {date.slice(0, 4)} 年 {Number(date.slice(5, 7))} 月
          </b>
          <button aria-label="下一周" onClick={() => setFocus(addDay(date, 7))}>
            <ChevronRight />
          </button>
        </div>
      </div>
      <div className="week">
        {Array.from({ length: 7 }, (_, i) => {
          const d = addDay(start, i)
          const count =
            todo.filter((t) => t.a.date === d && !t.a.done).length +
            (d === today ? pending.length : 0)
          return (
            <button
              key={d}
              aria-label={
                dateCN(d) + ' 星期' + weekday(d) + ' ' + count + ' 项待办'
              }
              aria-pressed={date === d}
              aria-current={today === d ? 'date' : undefined}
              onClick={() => setFocus(d)}
            >
              <span>{d === today ? '今天' : '周' + weekday(d)}</span>
              <b>{Number(d.slice(-2))}</b>
              <i hidden={!count} />
            </button>
          )
        })}
      </div>
      <div className="spread agendaLabel">
        <b>{date === today ? '今日' : dateCN(date)}待办</b>
        {entries > 0 && (
          <small>
            已完成 {done} / {entries}
          </small>
        )}
      </div>
      {date === today &&
        pending.map((o) => (
          <div className="task" key={o.id}>
            <i className="tile orange">
              <ScanText />
            </i>
            <div className="fill">
              <b>核对{offerName(o)}</b>
              <small>
                {o.review.issues[0] || o.review.blocks[0] || o.vendor}
              </small>
            </div>
            <button className="link" onClick={() => open(o)}>
              去核对
              <ArrowRight />
            </button>
          </div>
        ))}
      {items.map(({ a, index, j }) => {
        const valid = policies.some((o) => o.id === j.plan?.main)
        const Icon = a.done
          ? Check
          : a.asset === '素材'
            ? Images
            : a.asset === '答疑'
              ? MessagesSquare
              : ClipboardCheck
        return (
          <div className="task" key={j.id}>
            <i
              className={
                'tile ' + (a.done ? 'mint' : a.asset === '答疑' ? 'purple' : '')
              }
            >
              <Icon />
            </i>
            <div className="fill">
              <b>{a.title}</b>
              <small>
                {a.channel} · {j.goal.name}
              </small>
            </div>
            <button
              className="link"
              onClick={() =>
                valid && !a.done ? visit(j, index) : go(jobLink(j))
              }
            >
              {!valid
                ? '更换政策'
                : a.done
                  ? '已完成'
                  : a.asset === '素材'
                    ? '去制作'
                    : a.asset === '答疑'
                      ? '去答疑'
                      : '去讲解'}
              <ArrowRight />
            </button>
          </div>
        )
      })}
      {!entries && (
        <div className="quiet">
          <CalendarCheck />
          {date === today ? '今天没有待办' : '当天没有安排'}
        </div>
      )}
      {next || previous ? (
        <button
          className="nextTask"
          onClick={() => setFocus((next || previous)!.a.date)}
        >
          <Clock3 />
          <span>
            {next ? '接下来' : '此前未完成'}　
            {dateCN((next || previous)!.a.date)} · {(next || previous)!.a.title}
          </span>
          <ChevronRight />
        </button>
      ) : (
        <button className="nextTask" onClick={() => go({ page: 'campaigns' })}>
          <ListChecks />
          查看全部营销任务
          <ChevronRight />
        </button>
      )}
    </section>
  )
}
function Shortcuts() {
  const { go, policies, group } = useWork()
  const port = policies.find((o) => isPort(o.review.plan))
  const tools: [string, LucideIcon, string, Nav][] = [
    ['录入政策', NotebookPen, '', { page: 'edit' }],
    ['制作海报', Images, 'purple', { page: 'studio' }],
    ['政策答疑', MessagesSquare, 'mint', { page: 'sales', tab: 0 }],
    group
      ? [
          '携转对比',
          ArrowLeftRight,
          'orange',
          { page: 'sales', tab: 1, id: port?.id },
        ]
      : ['办理须知', FileCheck2, 'orange', { page: 'sales', tab: 2 }],
  ]
  return (
    <section className="panel quick">
      <h2>快捷操作</h2>
      <div>
        {tools.map(([label, Icon, color, target]) => (
          <button key={label} onClick={() => go(target)}>
            <i className={'tile ' + color}>
              <Icon />
            </i>
            {label}
          </button>
        ))}
      </div>
    </section>
  )
}
export function Home() {
  const { setHomeSlot } = useAssistantBindings()
  const { now, jobs, group, policies, go, open } = useWork()
  const today = day(now)
  const active = jobs.filter(
    (j) => j.active && j.plan?.actions.some((a) => !a.done),
  )
  const items = [...active, ...jobs.filter((j) => !j.active)]
  const rank = (o: Offer) =>
    Number(group ? isPort(o.review.plan) : o.review.plan.kind === '校园卡')
  const shortlist = [...policies].sort((a, b) => rank(b) - rank(a)).slice(0, 3)
  return (
    <>
      <div className="spread head dashTitle">
        <div className="row">
          <h1>营销工作台</h1>
          <span>
            <CalendarDays />
            {dateCN(today)}　星期{weekday(today)}
          </span>
        </div>
        <div className="row">
          <DemoLink />
          <button className="primary" onClick={() => go({ page: 'new' })}>
            <Plus />
            新建营销任务
          </button>
        </div>
      </div>
      <div ref={setHomeSlot} />
      <Monthly />
      <div className="dashboard">
        <Spotlight items={items} />
        <Shortcuts />
        <Agenda />
        <section className="panel currentOffers">
          <div className="spread">
            <h2>
              可用政策 <small>{policies.length}</small>
            </h2>
            <button className="more" onClick={() => go({ page: 'library' })}>
              全部
              <ChevronRight />
            </button>
          </div>
          {shortlist.map((o) => (
            <button className="offerItem" key={o.id} onClick={() => open(o)}>
              <Sim offer={o} />
              <div className="fill">
                <b>{offerName(o)}</b>
                <small>
                  {priceText(o.review.plan)} · {o.vendor}
                </small>
              </div>
              <ChevronRight />
            </button>
          ))}
          {!shortlist.length && (
            <div className="quiet">
              <Layers3 />
              核对入库后，可在这里选品。
            </div>
          )}
          <button className="newOffer" onClick={() => go({ page: 'edit' })}>
            <Plus />
            录入政策
          </button>
        </section>
      </div>
    </>
  )
}
