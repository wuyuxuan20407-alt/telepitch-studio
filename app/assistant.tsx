'use client'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  ListChecks,
  LoaderCircle,
  MessageSquareText,
  Plus,
  X,
} from 'lucide-react'
import type { AgentReply, AssistantContext } from '@/lib/assistant'
import { audiences, offerName, reason, stateOf, type Offer } from '@/lib/work'
import { day } from '@/lib/shared'
import { AssistantBindings, useWork, type PageSelection } from './workspace'
import { Question } from './materials'
import { AssistantPlan } from './assistant-plan'
import { AssistantCreative } from './assistant-creative'
import { AssistantReview, newFeedback, reuseFeedback } from './assistant-review'

const links = {
  library: '政策库',
  sales: '售前助手',
  ledger: '销量与佣金',
  campaigns: '营销策划',
  studio: '创意工坊',
  execute: '任务详情',
}
const examples = [
  '北京高校迎新，想在新生群推校园卡',
  '我想在北京推广携号转网，先发朋友圈',
]
function ideas(c: AssistantContext) {
  if (c.page === 'ledger')
    return ['当前范围有多少有效单和未结佣单？', '帮我试算阶梯佣金']
  if (c.page === 'new')
    return ['根据表单中的推广目标制定方案', '已选政策是否适合该地区？']
  if (c.page === 'studio')
    return ['为当前政策准备海报和渠道文案', '这款卡有哪些办理限制？']
  if (c.job) return ['这个任务完成了多少？', '给这个任务做一份海报创意简报']
  if (c.page === 'library')
    return ['对比这几款政策的首次付款', '哪些卡可以在北京办理？']
  if (c.page === 'sales' || c.page === 'edit')
    return ['每月有多少流量？', '提前注销有违约金吗？']
  return [examples[c.group], '帮我看看有哪些可推广的政策']
}

export function AssistantWorkspace({ children }: { children: ReactNode }) {
  const { nav, job, group, policies, find, space, aside, now } = useWork()
  const [selection, setSelection] = useState<PageSelection>({})
  const [homeSlot, setHomeSlot] = useState<HTMLDivElement | null>(null)
  const [choice, chooseDemo] = useState<boolean>()
  const { scope, goal } = selection
  const bound = scope ? undefined : job
  const current =
    selection.id ??
    (nav.page === 'edit' ? undefined : nav.id) ??
    bound?.plan?.main
  const ids = scope ? [] : (selection.ids ?? (current ? [current] : []))
  const selected = ids.map(find).filter((o): o is Offer => !!o)
  const pinned =
    scope?.demo ?? selection.demo ?? bound?.demo ?? selected[0]?.demo
  const demoOnly =
    (policies.length > 0 ||
      !!space.book?.orders.length ||
      !!space.book?.entries.length) &&
    policies.every((o) => o.demo) &&
    !space.book?.orders.some((o) => !o.demo) &&
    !space.book?.entries.some((e) => !e.demo)
  const demo = pinned ?? choice ?? demoOnly
  const context: AssistantContext = {
    page: nav.page,
    group,
    demo,
    ids: ids.length ? ids : undefined,
    job: scope ? undefined : nav.job,
    index: nav.index,
    scope: scope && {
      ...scope,
      vendor: scope.vendor || undefined,
      offer: scope.offer || undefined,
    },
    goal: goal && {
      ...goal,
      start: goal.start || undefined,
      target:
        goal.target &&
        Number.isInteger(goal.target) &&
        goal.target > 0 &&
        goal.target <= 100000
          ? goal.target
          : undefined,
      budget:
        goal.budget !== undefined && goal.budget >= 0 && goal.budget <= 10000000
          ? goal.budget
          : undefined,
    },
  }
  const blocked = selected.some((o) => o.demo !== demo)
    ? '请分开选择示例与正式政策。'
    : scope &&
        (!scope.from ||
          !scope.to ||
          scope.to < scope.from ||
          scope.to > day(now))
      ? '请先核对账本日期范围。'
      : ids.length !== selected.length
        ? '所选政策已不可用，请重新选择。'
        : ''
  // A new conversation unmounts only the assistant. Keep manual forms, editor
  // contents and unsaved creative work alive when the user changes scope.
  const key = JSON.stringify([
    context,
    bound?.at,
    space.models?.selected.text,
    selected.map((o) => [o.at, o.revision, stateOf(o, now)]),
  ])
  return (
    <AssistantBindings.Provider
      value={{ demo, chooseDemo, setSelection, setHomeSlot }}
    >
      <div className={'work ' + (aside ? 'opened' : '')}>
        {children}
        <Conversation
          key={key}
          context={context}
          homeSlot={homeSlot}
          blocked={blocked}
          selected={selected}
          changeScope={pinned === undefined ? chooseDemo : undefined}
        />
      </div>
    </AssistantBindings.Provider>
  )
}

type Turn = { message: string; reply: AgentReply }
type Credential = { token: string; session: string }
const issue = (e: unknown) =>
  e instanceof Error ? e.message : '请求失败，请稍后重试。'
function Conversation({
  context,
  homeSlot,
  blocked,
  selected,
  changeScope,
}: {
  context: AssistantContext
  homeSlot: HTMLDivElement | null
  blocked: string
  selected: Offer[]
  changeScope?: (v: boolean) => void
}) {
  const { api, go, run, group, aside, setAside, space, job, policies } =
    useWork()
  const [turns, setTurns] = useState<Turn[]>([])
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [pending, wait] = useState('')
  const [editing, edit] = useState(false)
  const [cancelled, markCancelled] = useState(false)
  const composer = useRef<HTMLTextAreaElement>(null)
  const stream = useRef<HTMLDivElement>(null)
  const busy = useRef(false)
  const alive = useRef(true)
  const held = useRef<Credential | undefined>(undefined)
  const last = turns.at(-1)?.reply
  const preview = last?.preview
  const active = !!pending
  const { scope, demo } = context
  const scopedJob = scope ? space.jobs.find((j) => j.id === scope.job) : job
  const executing = context.page === 'execute' && job?.active
  const revisions = space.revisions?.filter((r) => r.job === job?.id) ?? []
  const actions = job?.plan?.actions ?? []
  const canAdjust =
    executing &&
    actions.some((a) => !a.done) &&
    !revisions.some((r) => r.status === '待确认')
  const main = job?.plan?.main
  const canReuse =
    canAdjust &&
    (revisions.some((r) => r.facts?.offer === main) ||
      actions.some((a) => a.note.trim() && (!a.offer || a.offer === main)))
  const prompts = executing
    ? [
        '帮我复盘当前任务',
        ...(canAdjust ? [newFeedback] : []),
        ...(canReuse ? [reuseFeedback] : []),
        ...(actions.some((a) => !a.done && a.asset === '素材')
          ? ['给这个任务做一份海报创意简报']
          : []),
      ]
    : ideas(context)
  const product =
    scope?.offer &&
    space.book?.orders.find((o) => o.demo === demo && o.offer === scope.offer)
  const scopeItem = space.offers.find((o) => o.id === scope?.offer)
  const text =
    space.models?.text.find((m) => m.id === space.models?.selected.text)
      ?.label || space.mode

  // Navigation can happen during a model request. Discard late results and
  // revoke any unconsumed preview, including one delivered after navigation.
  function revoke(credential?: Credential) {
    if (credential) void api('agentCancel', credential).catch(() => {})
  }
  useLayoutEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      revoke(held.current)
    }
  }, [])
  useLayoutEffect(() => {
    const panel = stream.current
    if (!panel) return
    const turn = panel.querySelector<HTMLElement>('.assistTurn:last-of-type')
    if (turn && !pending && !error && !cancelled)
      panel.scrollTop = turn.offsetTop
    else
      panel.scrollTop = pending || error || cancelled ? panel.scrollHeight : 0
  }, [aside, turns, pending, error, cancelled])
  useLayoutEffect(() => {
    // Do not steal the cursor when the user edits a field in the page.
    if (
      aside &&
      !document.activeElement?.matches('main input, main textarea, main select')
    )
      composer.current?.focus({ preventScroll: true })
  }, [aside])

  function reset() {
    if (busy.current) return
    revoke(held.current)
    held.current = undefined
    setTurns([])
    setError('')
    setDraft('')
    edit(false)
    markCancelled(false)
    composer.current?.focus()
  }
  function removePreview() {
    setTurns((history) =>
      history.map((t) =>
        t.reply.preview
          ? { ...t, reply: { ...t.reply, preview: undefined } }
          : t,
      ),
    )
  }
  async function send() {
    const message = draft.trim()
    if (!message || busy.current || blocked) return
    busy.current = true
    setAside(true)
    wait(message)
    setError('')
    setDraft('')
    markCancelled(false)
    removePreview()
    const previous = held.current
    held.current = undefined
    try {
      const reply = await api<AgentReply>('agent', {
        message,
        context,
        session: last?.session,
      })
      const credential = reply.preview
        ? { session: reply.session, token: reply.preview.token }
        : undefined
      if (!alive.current) {
        revoke(credential)
        return
      }
      held.current = credential
      setTurns((history) => [...history.slice(-5), { message, reply }])
      edit(false)
    } catch (e) {
      revoke(previous)
      if (!alive.current) return
      setError(issue(e))
      setDraft(message)
    } finally {
      busy.current = false
      wait('')
    }
  }
  async function decide(confirm: boolean) {
    const credential = held.current
    if (!credential || !preview || busy.current) return
    busy.current = true
    setError('')
    try {
      if (confirm) {
        const id = await api<string>('agentConfirm', credential)
        held.current = undefined
        if (alive.current) go({ page: 'execute', job: id })
      } else {
        await api('agentCancel', credential)
        held.current = undefined
        removePreview()
        edit(false)
        markCancelled(true)
      }
    } catch (e) {
      setError(issue(e))
    } finally {
      busy.current = false
    }
  }
  function fill(value: string) {
    setDraft(value)
    composer.current?.focus({ preventScroll: true })
  }
  function jump(link: string) {
    if (!Object.hasOwn(links, link)) return
    const page = link as keyof typeof links
    if (page === context.page) {
      setAside(false)
      return
    }
    const only = selected.length === 1 ? selected[0].id : undefined
    if (page === 'execute') {
      if (context.job) go({ page, job: context.job })
      return
    }
    if (page === 'ledger') {
      go({ page, example: demo, job: context.job, id: only })
      return
    }
    const id = ['sales', 'studio'].includes(page)
      ? (only ?? policies.find((o) => o.demo === demo)?.id)
      : undefined
    go({ page, id })
  }
  const range = (
    <div className="assistRange">
      <span>{scope ? '全部客群' : audiences[group]}</span>
      {changeScope ? (
        <select
          aria-label="助手数据范围"
          value={Number(demo)}
          onChange={(e) => changeScope(e.target.value === '1')}
        >
          <option value="0">正式数据</option>
          <option value="1">示例数据</option>
        </select>
      ) : (
        <span>{demo ? '示例数据' : '正式数据'}</span>
      )}
      <span>{text}</span>
    </div>
  )

  return (
    <>
      {homeSlot &&
        !aside &&
        createPortal(
          <form
            className="assistEntry"
            onSubmit={(e) => {
              e.preventDefault()
              if (draft.trim()) void send()
              else setAside(true)
            }}
          >
            <label htmlFor="assistGoal">
              <MessageSquareText />
              说说你的推广目标
            </label>
            <input
              id="assistGoal"
              autoComplete="off"
              maxLength={600}
              placeholder={examples[group]}
              value={draft}
              disabled={active}
              onChange={(e) => setDraft(e.target.value)}
            />
            <button type="submit" className="primary" disabled={active}>
              {active
                ? '分析中'
                : draft.trim()
                  ? '发送'
                  : turns.length
                    ? '继续对话'
                    : '打开助手'}
              <ArrowRight />
            </button>
          </form>,
          homeSlot,
        )}
      {aside && (
        <section
          className="drawer assist"
          role="complementary"
          aria-label="营销助手"
        >
          <div className="assistHeader">
            <div className="spread">
              <h2>
                <MessageSquareText /> 营销助手
              </h2>
              <div className="row">
                <button
                  onClick={reset}
                  disabled={active}
                  className="assistReset"
                >
                  <Plus /> 新对话
                </button>
                <button aria-label="关闭侧栏" onClick={() => setAside(false)}>
                  <X />
                </button>
              </div>
            </div>
            {range}
            {scopedJob && (
              <small>
                任务 · {scopedJob.goal.name}
                {context.index !== undefined &&
                  ' · ' + scopedJob.plan?.actions[context.index]?.channel}
              </small>
            )}
            {scope && (
              <small>
                {[
                  scope.from + ' 至 ' + scope.to,
                  scope.vendor,
                  product
                    ? product.product + ' V' + product.revision
                    : scopeItem &&
                      offerName(scopeItem) + ' V' + scopeItem.revision,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            )}
            {selected.length > 0 && (
              <small>
                {selected
                  .map((o) => offerName(o) + ' V' + o.revision)
                  .join('、')}
              </small>
            )}
            {blocked && <p className="assistRisk">{blocked}</p>}
          </div>
          <div className="assistStream" ref={stream}>
            {!turns.length && !active && !error && (
              <>
                <h3>
                  {scope
                    ? '从当前账本筛选开始'
                    : executing
                      ? '复盘这次推广'
                      : context.goal
                        ? '沿用表单里的推广目标'
                        : selected.length
                          ? '围绕所选政策分析'
                          : '今天想推进什么？'}
                </h3>
                <p>
                  {scope
                    ? '可查销量、试算佣金。实际收支请手动登记。'
                    : executing
                      ? '结合本任务的执行备注和账本记录复盘。你也可以补充反馈，核对差异并接受后才会更新剩余计划。'
                      : context.page === 'studio'
                        ? '先看渠道文案和四个创意方向。使用在线生图前，会请你确认模型与张数。'
                        : '先查政策、比较套餐，再排推广计划。确认后才会创建任务。'}
                </p>
                <div className="assistExamples">
                  {prompts.map((item) => (
                    <button key={item} onClick={() => fill(item)}>
                      {item}
                      <ArrowUpRight />
                    </button>
                  ))}
                </div>
                {!scope && !policies.some((o) => o.demo === demo) && (
                  <button
                    className="link"
                    onClick={() => go({ page: 'library' })}
                  >
                    前往政策库核对政策 <ArrowRight />
                  </button>
                )}
                {!scope && !blocked && (
                  <QuickQuestion selected={selected} demo={!!demo} />
                )}
              </>
            )}
            {turns.map(({ message, reply }, index) => (
              <article className="assistTurn" key={index}>
                <div className="assistUser">{message}</div>
                <div className="assistAnswer" role="status">
                  {reply.review?.pending &&
                  revisions.some(
                    (r) =>
                      r.id === reply.review?.pending && r.status !== '待确认',
                  )
                    ? '这次调整建议已处理，结果见下方任务复盘。'
                    : reply.answer}
                </div>
                {!!reply.steps.length && (
                  <details className="assistTrace">
                    <summary>
                      <ListChecks /> 查看执行依据 · {reply.steps.length} 步
                    </summary>
                    {reply.steps.map((s, i) => (
                      <div key={i}>
                        <div className="spread">
                          <b>{s.title}</b>
                          <span>{s.ms} ms</span>
                        </div>
                        <small>{s.detail}</small>
                      </div>
                    ))}
                    {reply.usage && <small>{reply.usage}</small>}
                  </details>
                )}
                {reply.creative && (
                  <AssistantCreative
                    key={reply.creative.board.id}
                    draft={reply.creative}
                    busy={active}
                  />
                )}
                {reply.review && (
                  <AssistantReview
                    review={reply.review}
                    latest={index === turns.length - 1}
                    busy={active}
                    fill={fill}
                  />
                )}
                {!reply.creative &&
                  !reply.review &&
                  reply.link &&
                  Object.hasOwn(links, reply.link) && (
                    <button className="link" onClick={() => jump(reply.link!)}>
                      打开{links[reply.link as keyof typeof links]}{' '}
                      <ArrowRight />
                    </button>
                  )}
              </article>
            ))}
            {preview && (
              <AssistantPlan
                preview={preview}
                editing={editing || !!draft.trim()}
                busy={active}
                review={() => {
                  edit(true)
                  composer.current?.focus({ preventScroll: true })
                }}
                confirm={() =>
                  run('正在核对方案并创建任务', () => decide(true))
                }
                cancel={() => run('正在取消方案', () => decide(false))}
              />
            )}
            {cancelled && <div role="status">已取消方案，未创建任务。</div>}
            {active && (
              <>
                <div className="assistUser">{pending}</div>
                <div className="row" role="status">
                  <LoaderCircle className="spin" />
                  正在分析，请稍候…
                </div>
              </>
            )}
            {error && (
              <div role="alert" className="assistRisk">
                {error}
              </div>
            )}
          </div>
          <div className="assistCompose">
            {editing && (
              <div className="spread">
                <span>修改后发送，原方案将失效</span>
                <button onClick={() => edit(false)}>退出修改</button>
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void send()
              }}
            >
              <textarea
                ref={composer}
                value={draft}
                rows={2}
                aria-label="给营销助手发消息"
                autoComplete="off"
                placeholder={
                  editing
                    ? '例如，改成 3 天，预算降为 0 元'
                    : preview
                      ? '更改条件后发送，将重新分析'
                      : turns.length
                        ? '补充信息或继续提问'
                        : '输入推广目标或问题…'
                }
                maxLength={600}
                readOnly={active}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === 'Enter' &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault()
                    void send()
                  }
                }}
              />
              <div className="spread">
                <span>
                  {draft.length
                    ? draft.length + ' / 600'
                    : '请勿输入客户个人信息'}
                </span>
                <button
                  type="submit"
                  className="primary"
                  disabled={!draft.trim() || active || !!blocked}
                >
                  {error && draft ? '重试' : editing ? '重新分析' : '发送'}{' '}
                  <ArrowUp />
                </button>
              </div>
            </form>
            <small>
              {executing
                ? '任务记录可跨会话复盘 · 对话仅保留最近 6 轮'
                : '仅供内部参考 · 临时保留最近 6 轮对话'}
            </small>
          </div>
        </section>
      )}
    </>
  )
}

function QuickQuestion({
  selected,
  demo,
}: {
  selected: Offer[]
  demo: boolean
}) {
  const { policies, job } = useWork()
  const available = (selected.length ? selected : policies).filter(
    (o) => o.demo === demo && policies.includes(o),
  )
  const [id, choose] = useState('')
  const o = available.find((o) => o.id === id) || available[0]
  if (!o) return null
  return (
    <details className="assistManual">
      <summary>单款政策快速答疑</summary>
      {job?.plan && <p>{job.plan.concern}</p>}
      <label>
        依据政策
        <select
          disabled={available.length < 2}
          value={o.id}
          onChange={(e) => choose(e.target.value)}
        >
          {available.map((p) => (
            <option key={p.id} value={p.id}>
              {offerName(p)} · {p.vendor} · V{p.revision}
            </option>
          ))}
        </select>
      </label>
      <p>
        {reason(
          o,
          available.find((p) => p !== o),
        )}
      </p>
      <Question key={o.id} offer={o} />
    </details>
  )
}
