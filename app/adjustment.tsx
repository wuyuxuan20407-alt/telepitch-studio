'use client'
import { useState } from 'react'
import type { Job } from '@/lib/work'
import { fit, plannedCents, remainingGoal } from '@/lib/work'
import { blank, planningFacts, sameFacts, yuan } from '@/lib/ledger'
import type { Revision } from '@/lib/changes'
import { useWork } from './workspace'

export function Adjustment({ job }: { job: Job }) {
  const { space, api, run, go } = useWork()
  const [feedback, write] = useState('')
  const history = (space.revisions || []).filter((r) => r.job === job.id)
  const r = history.find((x) => x.status === '待确认')
  const facts = planningFacts(job, space.book ?? blank)
  const done = job.plan!.actions.every((a) => a.done)
  return (
    <section className="panel adjust">
      <div className="spread">
        <h2>执行反馈</h2>
        <button
          className="link"
          onClick={() =>
            go({
              page: 'ledger',
              job: job.id,
              example: job.demo,
            })
          }
        >
          登记销量与支出 →
        </button>
      </div>
      <small>
        整个任务 · 已报 {facts.reported} 单 · 有效 {facts.valid} 单 · 实际支出{' '}
        {yuan(facts.spent)}
      </small>
      {!done && !r && (
        <>
          <textarea
            aria-label="执行反馈"
            placeholder="例如，今天有 8 人咨询，大家都问提前注销要不要赔钱。"
            maxLength={300}
            value={feedback}
            onChange={(e) => write(e.target.value)}
          />
          <div className="spread">
            <small>
              {space.mode} ·
              请先去除客户个人信息。在线调整会发送反馈原文与关联单量，不自动记单或改账。
            </small>
            <button
              className="outline"
              disabled={!feedback.trim()}
              onClick={() =>
                run('调整剩余计划', async () => {
                  await api('adjust', { feedback, id: job.id })
                })
              }
            >
              调整剩余计划
            </button>
          </div>
        </>
      )}
      {r && <RevisionProposal job={job} revision={r} restoreFeedback={write} />}
      {done && !r && <small>已完成全部动作，无需调整。</small>}
      {history
        .filter((x) => x.status !== '待确认')
        .map((x) => (
          <details key={x.id}>
            <summary>
              {x.status} · {x.feedback}
            </summary>
            <p>{x.reason}</p>
            {x.after.map(
              (a, i) =>
                !a.done && (
                  <p key={a.date}>
                    {a.date}　{x.before[i].title} → {a.title}
                  </p>
                ),
            )}
          </details>
        ))}
    </section>
  )
}

export function RevisionProposal({
  job,
  revision: r,
  busy = false,
  restoreFeedback,
}: {
  job: Job
  revision: Revision
  busy?: boolean
  restoreFeedback?: (feedback: string) => void
}) {
  const { space, api, run, now } = useWork()
  if (r.status !== '待确认' || r.job !== job.id) return null
  const policy = space.offers.find((o) => o.id === job.plan?.main)
  const stale =
    !job.active ||
    !job.plan ||
    !policy ||
    !!fit(policy, remainingGoal(job), now) ||
    job.plan.actions.every((a) => a.done) ||
    JSON.stringify(job.plan.actions) !== JSON.stringify(r.before) ||
    !sameFacts(r.facts, planningFacts(job, space.book ?? blank))
  function decide(accept: boolean) {
    if (busy || (accept && stale)) return
    run('处理建议', async () => {
      await api('decide', { id: r.id, accept })
      restoreFeedback?.(accept ? '' : r.feedback)
    })
  }
  return (
    <>
      <strong>
        {r.mode} · {stale ? '建议已失效' : '待确认'}
      </strong>
      {restoreFeedback && <p>{r.feedback}</p>}
      <p>{r.reason}</p>
      <small>
        已支出 {yuan(r.spent)} · 剩余预算 {yuan(r.remaining)} · 未完成计划投入{' '}
        {yuan(plannedCents(r.before.filter((a) => !a.done)))} →{' '}
        {yuan(plannedCents(r.after.filter((a) => !a.done)))}
      </small>
      {r.after.map(
        (a, i) =>
          JSON.stringify(a) !== JSON.stringify(r.before[i]) && (
            <div className="hint" key={a.date}>
              {a.date} · {a.channel}　{r.before[i].title}（¥
              {r.before[i].cost || 0}） → {a.title}（¥{a.cost || 0}）
            </div>
          ),
      )}
      {stale && (
        <p className="warn">
          请放弃旧建议，再按最新政策、进度、订单和支出重新提交。原反馈会保留。
        </p>
      )}
      <div className="row end">
        <button
          className="outline"
          disabled={busy}
          onClick={() => decide(false)}
        >
          放弃建议
        </button>
        <button
          disabled={busy || stale}
          className="primary"
          onClick={() => decide(true)}
        >
          接受调整
        </button>
      </div>
    </>
  )
}
