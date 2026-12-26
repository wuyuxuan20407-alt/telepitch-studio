'use client'
import { CalendarDays, Check, PencilLine } from 'lucide-react'
import type { AgentPreview } from '@/lib/assistant'
import { priceText } from '@/lib/shared'
import { dateLabel, offerName, plannedCents } from '@/lib/work'
import { yuan } from '@/lib/ledger'
import { useWork } from './workspace'

export function AssistantPlan({
  preview,
  editing,
  busy,
  review,
  cancel,
  confirm,
}: {
  preview: AgentPreview
  editing: boolean
  busy: boolean
  review: () => void
  cancel: () => void
  confirm: () => void
}) {
  const { policies, now } = useWork()
  const { goal: g, plan: p } = preview
  const main = policies.find((o) => o.id === p.main)
  const options = policies.filter(
    (o) => g.ids.includes(o.id) && o.demo === preview.demo,
  )
  const expires = Math.ceil((preview.expires - now) / 60000)
  const reason =
    expires <= 0
      ? '方案已过期，请重新分析。'
      : !main || options.length !== g.ids.length
        ? '政策已变化，请重新选品。'
        : editing
          ? '发送修改要求后重新核对方案。'
          : ''
  return (
    <section className="assistPlan" aria-label="待确认方案">
      <div className="assistPlanTitle">
        <div className="spread">
          <b>
            <CalendarDays /> {g.days} 天推广方案
          </b>
          <span>{preview.demo ? '示例' : '正式'} · 待确认</span>
        </div>
        <h3>{g.name}</h3>
        <div>
          {g.start} 至 {p.actions.at(-1)?.date} · 北京时间
        </div>
      </div>
      <div className="assistSection">
        <dl className="assistTargets">
          <div>
            <dt>目标有效单</dt>
            <dd>{g.target} 单</dd>
          </div>
          <div>
            <dt>预算上限</dt>
            <dd>{yuan(Math.round(g.budget * 100))}</dd>
          </div>
          <div>
            <dt>计划投入</dt>
            <dd>{yuan(plannedCents(p.actions))}</dd>
          </div>
        </dl>
        <div>
          {g.city} · {g.kind} · {g.channels.join('、')}
        </div>
        <small>
          办理地 {g.applyCity || g.city}　激活地 {g.activationCity || g.city}
          {g.numberRegion && '　号码归属地 ' + g.numberRegion}
        </small>
        {g.focus && <small>侧重点 · {g.focus}</small>}
      </div>
      {main && (
        <div className="assistSection">
          <b>
            主推 · {offerName(main)} V{main.revision}
          </b>
          <small>
            {priceText(main.review.plan)} · {main.vendor}
          </small>
          <p>{p.why}</p>
          {options
            .filter((o) => o.id !== p.main)
            .map((o) => (
              <small key={o.id}>
                备选 · {offerName(o)} V{o.revision} · {priceText(o.review.plan)}
              </small>
            ))}
          {p.concern && <div className="assistRisk">注意　{p.concern}</div>}
        </div>
      )}
      <div className="assistSection">
        <b>逐日安排</b>
        {p.approach.length > 0 && (
          <details>
            <summary>推广思路</summary>
            {p.approach.map((v, i) => (
              <p key={i}>{v}</p>
            ))}
          </details>
        )}
        <ol>
          {p.actions.map((action, i) => (
            <li key={i}>
              <time dateTime={action.date}>{dateLabel(action.date)}</time>
              <div>
                <b>
                  {action.channel} · {action.asset}
                </b>
                <div>{action.title}</div>
              </div>
              <span>{yuan(Math.round((action.cost ?? 0) * 100))}</span>
            </li>
          ))}
        </ol>
        <small>
          {reason ||
            '约 ' +
              expires +
              ' 分钟内有效。确认后创建执行中任务，不记账、不生图。'}
        </small>
        <div className="assistDecisions">
          <button onClick={cancel} disabled={busy}>
            取消方案
          </button>
          <button className="outline" onClick={review} disabled={busy}>
            <PencilLine /> 修改重算
          </button>
          <button
            className="primary"
            onClick={confirm}
            disabled={busy || !!reason}
          >
            <Check /> 确认创建
          </button>
        </div>
      </div>
    </section>
  )
}
