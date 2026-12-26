'use client'
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Copy, Images } from 'lucide-react'
import { layoutNames, type CreativeDraft } from '@/lib/studio'
import { themes } from '@/lib/themes'
import { offerName, type Job, type Offer } from '@/lib/work'
import { useWork } from './workspace'

const invalid = '简报已失效，请让助手重新准备。'
const issue = (e: unknown) => (e instanceof Error ? e.message : invalid)

function unavailable(
  d: CreativeDraft,
  o: Offer | undefined,
  job: Job | undefined,
  now: number,
) {
  if (d.expires <= now) return '简报已过期，请让助手重新准备。'
  if (!o || o.id !== d.offer || o.revision !== d.revision)
    return '政策版本已变化，请使用已确认的最新政策。'
  const action = job?.plan?.actions[d.index ?? -1]
  if (
    d.job &&
    (!job?.active ||
      job.id !== d.job ||
      job.plan?.main !== d.offer ||
      action?.asset !== '素材' ||
      action.done ||
      action.channel !== d.channel ||
      (action.offer && action.offer !== d.offer))
  )
    return '关联任务已变化，请从任务重新准备简报。'
  return ''
}

export type CreativeSource = {
  draft: CreativeDraft
  verify: () => Promise<CreativeDraft>
}

export function DraftTime({ draft }: { draft: CreativeDraft }) {
  const { now } = useWork()
  const minutes = Math.max(1, Math.ceil((draft.expires - now) / 60000))
  return <small role="timer">简报剩余 {minutes} 分钟，离开前请保存作品。</small>
}

// Navigation stores only references. Loading a draft never plans or renders art.
export function useCreativeSource(o?: Offer) {
  const { api, nav, job, now } = useWork()
  const [draft, setDraft] = useState<CreativeDraft>()
  const [failure, fail] = useState('')
  const { id, creative: board } = nav
  async function verify() {
    try {
      const d = await api<CreativeDraft>('creativeDraft', { id, board })
      if (
        d.board.id !== board ||
        d.offer !== id ||
        d.job !== nav.job ||
        d.index !== nav.index ||
        d.board.directions.length !== 4
      )
        throw Error(invalid)
      const error = unavailable(d, o, job, now)
      if (error) throw Error(error)
      return d
    } catch (e) {
      fail(issue(e))
      throw e
    }
  }
  useEffect(() => {
    if (!board || !id || !o) return
    let ignore = false
    void verify()
      .then((d) => {
        if (!ignore) setDraft(d)
      })
      .catch(() => {}) // verify has already marked this draft unavailable.
    return () => {
      ignore = true
    }
  }, [board, id, o?.revision])
  const error = failure || (draft && unavailable(draft, o, job, now))
  return { error, source: draft && !error ? { draft, verify } : undefined }
}

export function Directions({ draft }: { draft: CreativeDraft }) {
  return (
    <div className="creativeDirections">
      {draft.board.directions.map((direction, i) => (
        <details key={i}>
          <summary>
            <span style={{ backgroundColor: direction.accent }} />
            <b>{direction.title}</b>
            <small>{layoutNames[direction.layout]}</small>
          </summary>
          <p>{direction.scene}</p>
        </details>
      ))}
    </div>
  )
}

export function AssistantCreative({
  draft,
  busy,
}: {
  draft: CreativeDraft
  busy: boolean
}) {
  const { api, policies, jobs, now, go } = useWork()
  const [failure, fail] = useState('')
  const [note, notify] = useState('')
  const [pending, wait] = useState(false)
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  const o = policies.find((p) => p.id === draft.offer)
  const job = jobs.find((j) => j.id === draft.job)
  const error = failure || unavailable(draft, o, job, now)
  if (!o || error)
    return (
      <p role="alert" className="assistRisk">
        {error}
      </p>
    )
  async function copy() {
    if (busy || pending) return
    wait(true)
    notify('')
    try {
      const fresh = await api<CreativeDraft>('creativeDraft', {
        id: draft.offer,
        board: draft.board.id,
      })
      if (!live.current) return
      if (
        fresh.board.id !== draft.board.id ||
        fresh.offer !== draft.offer ||
        fresh.copy !== draft.copy ||
        unavailable(fresh, o, job, now)
      )
        throw Error(invalid)
      try {
        await navigator.clipboard.writeText(fresh.copy)
        notify('已复制渠道文案，发布前请再核对政策。')
      } catch {
        notify('无法访问剪贴板，请检查浏览器权限。')
      }
    } catch (e) {
      fail(issue(e))
    } finally {
      wait(false)
    }
  }
  function open(view: 'free' | 'template') {
    go({
      page: 'studio',
      view,
      creative: draft.board.id,
      id: draft.offer,
      job: draft.job,
      index: draft.index,
    })
  }
  return (
    <section className="assistPlan assistCreative" aria-label="创意简报">
      <div className="assistPlanTitle">
        <b>
          <Images /> 创意简报 · {draft.channel}
        </b>
        <h3>
          {offerName(o)} · V{draft.revision}
        </h3>
        {job && (
          <div>
            {job.goal.name} · 第 {(draft.index ?? 0) + 1} 项
          </div>
        )}
        {draft.brief.prompt && <div>{draft.brief.prompt}</div>}
      </div>
      <div className="assistSection">
        <div className="spread">
          <b>{draft.format}文案</b>
          <button className="link" disabled={pending || busy} onClick={copy}>
            <Copy /> {pending ? '核验中' : '复制文案'}
          </button>
        </div>
        <p>{draft.copy}</p>
        {note && <small role="status">{note}</small>}
      </div>
      <div className="assistSection">
        <b>四个画面方向</b>
        <Directions draft={draft} />
        <button
          className="primary wide"
          disabled={pending || busy}
          onClick={() => open('free')}
        >
          进入创意工坊 <ArrowRight />
        </button>
        <small>只打开简报，确认后才会调用付费生图。</small>
        <button
          className="link"
          disabled={pending || busy}
          onClick={() => open('template')}
        >
          用「{themes[draft.theme].name}」本地预设
        </button>
        <DraftTime draft={draft} />
      </div>
    </section>
  )
}
