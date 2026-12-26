'use client'
import { ClipboardList } from 'lucide-react'
import type { CampaignReview } from '@/lib/assistant'
import { yuan } from '@/lib/ledger'
import { day } from '@/lib/shared'
import { dateLabel } from '@/lib/work'
import { RevisionProposal } from './adjustment'
import { useWork } from './workspace'

export const newFeedback = '大家担心提前注销，调整剩余计划'
export const reuseFeedback = '根据上次反馈调整剩余计划'

export function AssistantReview({
  review,
  latest,
  busy,
  fill,
}: {
  review: CampaignReview
  latest: boolean
  busy: boolean
  fill: (value: string) => void
}) {
  const { job, space } = useWork()
  if (!job?.active || !job.plan || job.id !== review.job)
    return <p className="assistRisk">任务已变化，请重新打开任务复盘。</p>
  const revision = space.revisions?.find(
    (r) => r.job === job.id && r.id === review.pending,
  )
  // Show the snapshot as it was when asked. Decisions must always refer to
  // the exact live revision, never a newer proposal for the same task.
  const history = review.history.filter((r) => r.status !== '待确认')
  const topics = [
    ...new Set(
      [...review.notes, ...review.history].map((event) => event.topic),
    ),
  ]
  const canAdjust =
    latest &&
    !review.pending &&
    job.plan.actions.some((a) => !a.done) &&
    !space.revisions?.some((r) => r.job === job.id && r.status === '待确认')
  return (
    <section className="assistPlan assistReview" aria-label="任务复盘">
      <div className="assistPlanTitle">
        <div className="spread">
          <b>
            <ClipboardList /> 任务复盘
          </b>
          <span>
            已执行 {review.done} / {review.total} 项
          </span>
        </div>
        <h3>{job.goal.name}</h3>
        <progress
          aria-label="执行进度"
          value={review.done}
          max={review.total || 1}
        />
      </div>
      <div className="assistSection">
        <dl className="assistTargets">
          <div>
            <dt>有效单 / 目标</dt>
            <dd>
              {review.valid} / {review.target}
              <small>已报 {review.reported} 单</small>
            </dd>
          </div>
          <div>
            <dt>剩余预算</dt>
            <dd>
              {yuan(review.remaining)}
              <small>已支出 {yuan(review.spent)}</small>
            </dd>
          </div>
        </dl>
        <small>
          任务预算 {yuan(review.budget)} · 关联作品 {review.artworks} 张
        </small>
      </div>
      <div className="assistSection">
        <b>任务记忆 · 当前政策</b>
        <p>{topics.length ? topics.join('、') : '暂无执行备注或调整记录。'}</p>
        {(review.notes.length > 0 || history.length > 0) && (
          <details>
            <summary>
              执行备注 {review.notes.length} 条 · 近期调整 {history.length} 次
            </summary>
            <ol>
              {review.notes.map((entry, i) => (
                <li key={i}>
                  <time dateTime={entry.date}>{dateLabel(entry.date)}</time>
                  <b>{entry.topic}</b>
                  <span>{entry.channel}</span>
                </li>
              ))}
              {history.map((entry, i) => (
                <li key={i}>
                  <time dateTime={day(entry.at)}>
                    {dateLabel(day(entry.at))}
                  </time>
                  <b>{entry.topic}</b>
                  <span>{entry.status}</span>
                </li>
              ))}
            </ol>
          </details>
        )}
        {canAdjust && (
          <div className="reviewPrompts">
            <button
              className="link"
              disabled={busy}
              onClick={() => fill(newFeedback)}
            >
              填写新反馈
            </button>
            {topics.length > 0 && (
              <button
                className="link"
                disabled={busy}
                onClick={() => fill(reuseFeedback)}
              >
                沿用上次反馈
              </button>
            )}
          </div>
        )}
      </div>
      {review.pending && (
        <div className="assistSection reviewDecision">
          {!revision ? (
            <small>建议已不可用，请重新复盘。</small>
          ) : revision.status !== '待确认' ? (
            <b role="status">
              {revision.status === '已应用'
                ? '已应用调整，剩余计划已更新。'
                : '已放弃建议，计划保持不变。'}
            </b>
          ) : latest ? (
            <RevisionProposal job={job} revision={revision} busy={busy} />
          ) : (
            <small>这份建议待确认，可在任务页处理。</small>
          )}
        </div>
      )}
    </section>
  )
}
