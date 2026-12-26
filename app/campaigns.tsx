'use client'
import { Adjustment } from './adjustment'
import { useState } from 'react'
import { Sim, artwork, jobLink } from './dashboard'
import {
  Plus,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Check,
  LockKeyhole,
  CalendarDays,
  ArrowLeft,
  Search,
  MessagesSquare,
  Images,
  ClipboardCheck,
} from 'lucide-react'
import { Heading, useAssistantPage, useWork } from './workspace'
import {
  channels,
  addDay,
  dateLabel,
  fit,
  kindOf,
  kinds,
  offerName,
  ordered,
  plannedCents,
  remainingGoal,
  replacementActions,
  replacementAdvice,
  reason,
  type Action,
  type Goal,
  type Job,
  type Offer,
} from '@/lib/work'
import { day, metrics, priceText } from '@/lib/shared'

function taskState(j: Job) {
  if (!j.plan) return '草稿'
  if (!j.active) return '待确认'
  return j.plan.actions.every((a) => a.done) ? '已完成' : '执行中'
}
function JobList({ jobs }: { jobs: Job[] }) {
  const { go, policies } = useWork()
  return (
    <>
      {jobs.map((j) => {
        const p = j.plan,
          g = j.goal,
          n = p?.actions.filter((a) => a.done).length || 0
        const label =
          p &&
          !policies.some((o) => o.id === p.main) &&
          taskState(j) !== '已完成'
            ? '需更新政策'
            : taskState(j)
        const next = p?.actions.find((a) => !a.done)
        return (
          <button
            key={j.id}
            className="job line wide"
            onClick={() => go(jobLink(j))}
          >
            <img alt="" src={artwork(g.kind)} />
            <div className="fill">
              <b>{g.name || '未命名营销任务'}</b>
              <small>
                {j.demo ? '示例 · ' : ''}
                {dateLabel(g.start)} 起 · {g.days} 天 ·{' '}
                {g.channels.join('、') || '渠道待选'}
              </small>
            </div>
            {j.active && next && (
              <div className="upNext">
                <small>下一步 · {dateLabel(next.date)}</small>
                {next.title}
              </div>
            )}
            <div className="jobMeter">
              <span
                className={
                  'stateTag ' +
                  (label === '执行中'
                    ? 'good'
                    : label === '待确认' || label === '需更新政策'
                      ? 'waiting'
                      : '')
                }
              >
                {label}
              </span>
              {j.active && (
                <small>
                  <progress value={n} max={g.days} /> {n} / {g.days}
                </small>
              )}
            </div>
            <ChevronRight />
          </button>
        )
      })}
    </>
  )
}
export function Schedule() {
  const { go, jobs } = useWork()
  const [tab, choose] = useState(0),
    [query, search] = useState('')
  const states = ['全部任务', '执行中', '待确认', '草稿', '已完成']
  const list = jobs.filter((j) =>
    [j.goal.name, j.goal.city, ...j.goal.channels]
      .join(' ')
      .includes(query.trim()),
  )
  const filtered = list.filter((j) => !tab || taskState(j) === states[tab])
  return (
    <>
      <Heading title="营销策划">
        <button className="primary" onClick={() => go({ page: 'new' })}>
          <Plus />
          新建营销任务
        </button>
      </Heading>
      <section className="panel campaigns">
        <div className="tabs statusTabs">
          {states.map((s, i) => (
            <button key={s} aria-pressed={tab === i} onClick={() => choose(i)}>
              {s}
              <em>
                {i
                  ? list.filter((j) => taskState(j) === s).length
                  : list.length}
              </em>
            </button>
          ))}
        </div>
        <label className="search">
          <Search />
          <input
            type="search"
            placeholder="搜索任务、地区或渠道"
            aria-label="搜索营销任务"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        {filtered.length ? (
          <JobList jobs={filtered} />
        ) : jobs.length ? (
          <div className="empty">暂无符合条件的任务</div>
        ) : (
          <div className="empty">
            <CalendarDays />
            <h2>准备第一次推广</h2>
            <p>从已确认的政策开始，选择你的渠道和目标。</p>
            <button className="outline" onClick={() => go({ page: 'library' })}>
              去政策库选品
            </button>
          </div>
        )}
      </section>
    </>
  )
}
function Steps({ step }: { step: number }) {
  return (
    <div className="steps">
      {['填写目标', '确认方案', '执行推广'].map((s, i) => (
        <span className={step === i ? 'active' : ''} key={s}>
          <i>{step > i ? <Check /> : i + 1}</i>
          {s}
        </span>
      ))}
    </div>
  )
}
function Selected({ o }: { o: Offer }) {
  const p = o.review.plan
  return (
    <div className="picked">
      <img
        src={
          p.kind === '校园卡'
            ? '/assets/campus.png'
            : p.kind === '携号转网' || p.kind === '政企卡'
              ? '/assets/business.webp'
              : '/assets/tech.webp'
        }
        alt=""
      />
      <h2 className="prodTitle">
        <Sim offer={o} /> {offerName(o)}
      </h2>
      <p>{priceText(p)}</p>
      <p>{metrics(p)}</p>
      <p>{p.conditions.join(' · ')}</p>
      <div className="splitTitle">
        <div>
          <b>
            <LockKeyhole /> 代理佣金
          </b>
          <small>仅内部可见</small>
        </div>
        <b>{o.commission ? o.commission + ' 元 / 单' : '待核实'}</b>
      </div>
    </div>
  )
}
type Locations = Pick<Goal, 'applyCity' | 'activationCity' | 'numberRegion'>
function LocationFields({
  g,
  update,
}: {
  g: Goal
  update: (patch: Locations) => void
}) {
  const { policies } = useWork()
  return (
    <>
      {' '}
      <div className="pair">
        <label>
          办理地
          <input
            value={g.applyCity ?? ''}
            maxLength={24}
            placeholder={'同推广地 · ' + g.city}
            onChange={(e) => update({ applyCity: e.target.value })}
          />
        </label>
        <label>
          激活地
          <input
            value={g.activationCity ?? ''}
            maxLength={24}
            placeholder={'同推广地 · ' + g.city}
            onChange={(e) => update({ activationCity: e.target.value })}
          />
        </label>
      </div>
      {(g.kind === '携号转网' ||
        policies.some(
          (t) => kindOf(t.review.plan) === g.kind && t.numberRegion,
        )) && (
        <label>
          原号码归属地
          <input
            maxLength={24}
            value={g.numberRegion ?? ''}
            placeholder="例如北京，不能用客户所在地推断"
            onChange={(e) => update({ numberRegion: e.target.value })}
          />
        </label>
      )}
    </>
  )
}
export function Builder() {
  const { nav, job, group, now, policies, go, api, run } = useWork()
  const initial = policies.filter((o) => nav.ids?.includes(o.id))
  const def =
    initial[0] ||
    ordered(
      policies.filter((o) => kindOf(o.review.plan) === kinds[group ? 2 : 0]),
    )[0] ||
    policies[0]
  const [g, set] = useState<Goal>(
    job?.goal || {
      group,
      name: '',
      kind: def ? kindOf(def.review.plan) : kinds[group ? 2 : 0],
      city: (def?.region || def?.activation)?.split('、')[0] || '北京',
      channels: [],
      target: 20,
      budget: 0,
      days: 7,
      start: day(now),
      focus: '',
      ids: nav.ids ?? (def ? [def.id] : []),
    },
  )
  useAssistantPage({ goal: g, ids: g.ids })
  const [picking, choose] = useState(!g.ids.length)
  const update = (v: Partial<Goal>) => set({ ...g, ...v })
  const picked = ordered(policies.filter((o) => g.ids.includes(o.id)))
  const selected = picked.filter((o) => !fit(o, g, now))
  const missing = [
    !g.name.trim() && '任务名称',
    !g.city.trim() && '推广地区',
    !g.channels.length && '推广渠道',
    (!Number.isInteger(g.target) || g.target < 1 || g.target > 100000) &&
      '有效单目标',
    !g.start && '开始日期',
    g.start && g.start < day(now) && '开始日期已过去',
    (g.budget < 0 || g.budget > 10000000) && '可用预算',
    (!selected.length || selected.length !== picked.length) && '适用政策',
  ].filter(Boolean)
  const mixed = selected.some((o) => o.demo !== selected[0].demo)
  const submit = (draft: boolean, thenLibrary = false) =>
    run(draft ? '保存草稿' : '正在核对政策并制定计划', async () => {
      const key = await api<string>(draft ? 'draft' : 'draftPlan', {
        id: job?.id,
        goal: { ...g, ids: picked.map((o) => o.id) },
      })
      go(
        thenLibrary
          ? { page: 'library' }
          : { page: draft ? 'campaigns' : 'review', job: key },
      )
    })
  const focus = (
    <label>
      推广侧重点（可选）
      <textarea
        value={g.focus}
        rows={2}
        placeholder="例如，优先考虑首次付款压力"
        onChange={(e) => update({ focus: e.target.value })}
        maxLength={300}
      />
    </label>
  )
  return (
    <>
      <Heading title="新建营销任务">
        <Steps step={0} />
      </Heading>
      <div className="two">
        <div className="form">
          <h2>推广目标</h2>
          <label>
            任务名称
            <input
              required
              value={g.name}
              maxLength={60}
              onChange={(e) => update({ name: e.target.value })}
              placeholder={
                group ? '例如北京携转客户咨询' : '例如北京高校迎新推广'
              }
            />
          </label>
          <div className="pair">
            <label>
              业务类型
              <select
                value={g.kind}
                onChange={(e) => {
                  update({ kind: e.target.value, ids: [], numberRegion: '' })
                  choose(true)
                }}
              >
                {kinds.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            <label>
              推广地区（客户所在地）
              <input
                value={g.city}
                maxLength={24}
                onChange={(e) => update({ city: e.target.value })}
              />
            </label>
          </div>
          <LocationFields g={g} update={update} />
          <div>
            现有渠道
            <div className="channelGrid">
              {channels.map((c) => (
                <label className="tick" key={c}>
                  <input
                    type="checkbox"
                    checked={g.channels.includes(c)}
                    onChange={(e) =>
                      update({
                        channels: e.target.checked
                          ? [...g.channels, c]
                          : g.channels.filter((x) => x !== c),
                      })
                    }
                  />
                  {c}
                </label>
              ))}
            </div>
          </div>
          <div className="pair">
            <label>
              目标有效单（单）
              <input
                type="number"
                min={1}
                max={100000}
                value={g.target || ''}
                onChange={(e) => update({ target: Number(e.target.value) })}
              />
            </label>
            <label>
              可用预算（元）
              <input
                type="number"
                min={0}
                max={10000000}
                value={g.budget}
                onChange={(e) => update({ budget: Number(e.target.value) })}
              />
            </label>
          </div>
          <div className="pair">
            <label>
              开始日期
              <input
                type="date"
                min={day(now)}
                value={g.start}
                onChange={(e) => update({ start: e.target.value })}
              />
            </label>
            <div>
              推广周期
              <div className="duration">
                {[3, 7].map((n) => (
                  <button
                    className={g.days === n ? 'primary' : 'outline'}
                    key={n}
                    onClick={() => update({ days: n })}
                  >
                    {n} 天
                  </button>
                ))}
              </div>
            </div>
          </div>
          {focus}
        </div>
        <div>
          <div className="spread">
            <h2>已选政策</h2>
            <button className="link" onClick={() => choose(!picking)}>
              {picking ? '收起' : '更换'}
            </button>
          </div>
          {picking && (
            <>
              {policies.map((o) => {
                const why = fit(o, g, now)
                return (
                  <label key={o.id} className="tick policyOption">
                    <input
                      type="checkbox"
                      checked={g.ids.includes(o.id)}
                      disabled={
                        !g.ids.includes(o.id) && (!!why || picked.length >= 5)
                      }
                      onChange={(e) =>
                        update({
                          ids: e.target.checked
                            ? [...g.ids, o.id]
                            : g.ids.filter((k) => k !== o.id),
                        })
                      }
                    />
                    <span>
                      {offerName(o)}
                      <small>
                        {o.vendor} · {why || priceText(o.review.plan)}
                      </small>
                    </span>
                  </label>
                )
              })}
              <button className="link" onClick={() => submit(true, true)}>
                保存草稿并去政策库
                <ArrowRight />
              </button>
            </>
          )}
          {picked
            .filter((o) => !selected.includes(o))
            .map((o) => (
              <p className="warn" key={o.id}>
                {offerName(o)} · {fit(o, g, now)}
              </p>
            ))}
          {selected[0] ? (
            <>
              <Selected o={selected[0]} />
              {selected.slice(1).map((o) => (
                <p key={o.id}>备选 · {offerName(o)}</p>
              ))}
            </>
          ) : (
            <p>请选择已确认且覆盖推广日期的政策。</p>
          )}
        </div>
      </div>
      <div className="foot end">
        <small className="fill">
          {mixed
            ? '示例与正式政策请分开选择。'
            : missing.length
              ? '待完善　' + missing.join('、')
              : g.days +
                ' 天 · ' +
                g.channels.length +
                ' 个渠道 · 已选 ' +
                selected.length +
                ' 款政策'}
        </small>
        <button className="outline" onClick={() => submit(true)}>
          保存草稿
        </button>
        <button
          className="primary"
          disabled={!!missing.length || mixed}
          onClick={() => submit(false)}
        >
          生成推广方案
          <ArrowRight />
        </button>
      </div>
    </>
  )
}
export function Brief() {
  const { job, go, policies, api, run, visit, now, space } = useWork()
  const p = job?.plan
  const [main, setMain] = useState(p?.main || ''),
    [acts, edit] = useState<Action[]>(p?.actions || []),
    [replace, rebind] = useState(''),
    [locations, setLocations] = useState<Locations>({}),
    [index, select] = useState<number>(),
    [note, setNote] = useState('')
  useAssistantPage({ id: job?.active ? p?.main : main })
  if (!job || !p) return <p>未找到任务。</p>
  const g = job.goal
  const remaining = remainingGoal(job)
  const options = policies.filter(
    (o) => g.ids.includes(o.id) && !fit(o, remaining, now),
  )
  const o = options.find((x) => x.id === (job.active ? p.main : main))
  const spent =
    space.book?.entries.reduce(
      (sum, e) =>
        e.job === job.id && e.type === '推广支出' ? sum + e.cents : sum,
      0,
    ) ?? 0
  const remainingBudget = Math.max(0, Math.round(g.budget * 100) - spent)
  const revisedGoal = { ...remaining, ...locations }
  const replacement = policies.find(
    (t) => t.id === replace && t.demo === job.demo && !fit(t, revisedGoal, now),
  )
  const preview =
    replacement &&
    (replacement.id === p.main
      ? p.actions
      : replacementActions(p, replacement, remainingBudget))
  const bind = () =>
    run('重新绑定政策', async () => {
      await api('rebind', { id: job.id, main: replace, locations })
      if (preview) edit(preview)
      setMain(replace)
      setLocations({})
      rebind('')
    })
  if (!o)
    return (
      <>
        <Heading title={g.name} />
        <div className="warn">
          原政策不可用或适用条件待核实，任务已暂停。请核实地区和剩余动作后重新选择政策。
        </div>
        <div className="form section">
          <LocationFields
            g={revisedGoal}
            update={(patch) => {
              setLocations({ ...locations, ...patch })
              rebind('')
            }}
          />
        </div>
        <div className="row section">
          <select
            aria-label="重新绑定政策"
            value={replace}
            onChange={(e) => rebind(e.target.value)}
          >
            <option value="">请选择新版</option>
            {policies
              .filter((t) => !fit(t, revisedGoal, now) && t.demo === job.demo)
              .map((t) => (
                <option value={t.id} key={t.id}>
                  {offerName(t)} · V{t.revision}
                </option>
              ))}
          </select>
          <button className="primary" disabled={!replacement} onClick={bind}>
            确认绑定
          </button>
          <button className="link" onClick={() => go({ page: 'library' })}>
            去政策库
          </button>
        </div>
        {policies
          .filter((t) => t === replacement)
          .map((t) => (
            <div key={t.id} className="hint">
              <b>
                {priceText(t.review.plan)} · {metrics(t.review.plan)}
              </b>
              <p>{t.review.plan.conditions.join('，')}</p>
              <small>
                {t.id === p.main
                  ? '仅更新任务地区，原动作和记录保留。'
                  : '确认后将重排未完成动作，清除其旧标题及备注。已完成记录和历史收支保留。'}
                剩余预算 {remainingBudget / 100} 元，新计划待投入{' '}
                {plannedCents((preview ?? []).filter((a) => !a.done)) / 100}{' '}
                元。
              </small>
            </div>
          ))}
        {(preview ?? p.actions).map((a) => (
          <div key={a.date} className="line">
            <span>{a.date}</span>
            <b>{a.title}</b>
            <small>
              {a.done
                ? '已完成 · 保留原记录'
                : preview
                  ? a.channel + ' · 预计 ' + (a.cost ?? 0) + ' 元'
                  : '待重新核对'}
            </small>
          </div>
        ))}
      </>
    )
  const update = (i: number, change: Partial<Action>) =>
    edit(acts.map((a, k) => (k === i ? { ...a, ...change } : a)))
  const advice = o.id === p.main ? p : replacementAdvice(o, g)
  const total = plannedCents(job.active ? p.actions : acts)
  const over = total > Math.round(g.budget * 100)
  const fee = Math.round(Number(o.commission) * 100)
  const back = (
    <button onClick={() => go({ page: 'campaigns' })}>
      <ChevronLeft />
      营销策划
    </button>
  )
  const intro = (
    <p>
      {g.start} — {p.actions.at(-1)?.date}　·　目标 {g.target} 单　·　预算{' '}
      {g.budget} 元　·　{advice.mode}
      {job.active && '　·　计划投入 ' + total / 100 + ' 元'}
    </p>
  )
  if (!job.active)
    return (
      <>
        <Heading title="确认推广方案" caption={back}>
          <Steps step={1} />
        </Heading>
        <h2>{g.name}</h2>
        {intro}
        <div className="two section">
          <div>
            <h2>主推产品</h2>
            <select
              className="fullInput"
              aria-label="主推产品"
              value={main}
              onChange={(e) => {
                const choice = options.find((t) => t.id === e.target.value)
                if (!choice) return
                edit(
                  choice.id === p.main
                    ? p.actions
                    : replacementActions(p, choice, remainingBudget),
                )
                setMain(choice.id)
              }}
            >
              {options.map((v) => (
                <option key={v.id} value={v.id}>
                  {offerName(v)} · {priceText(v.review.plan)}
                </option>
              ))}
            </select>
            <p>
              {metrics(o.review.plan)} · {o.review.plan.conditions.join('，')}
            </p>
            {options
              .filter((t) => t !== o)
              .map((t) => (
                <small key={t.id}>
                  备选 · {offerName(t)} · {priceText(t.review.plan)}
                </small>
              ))}
            <p>
              {reason(
                o,
                options.find((t) => t !== o),
              )}
            </p>
            <div className="splitTitle">
              <h2>怎么找到客户</h2>
            </div>
            {g.channels.map((c, i) => (
              <div key={c} className="line">
                <div>
                  <b>{c}</b>
                  <p>{advice.approach[i]}</p>
                </div>
              </div>
            ))}
            <div className="warn">{advice.concern}</div>
          </div>
          <div>
            <h2>预算安排</h2>
            <div className="count">
              ¥{total / 100}
              <small>计划投入 / 上限 ¥{g.budget}</small>
            </div>
            <p>
              {total === 0
                ? '未安排新增支出。'
                : fee > 0
                  ? '假设每单足额结算 ' +
                    o.commission +
                    ' 元，至少 ' +
                    Math.ceil(total / fee) +
                    ' 单可覆盖计划投入。'
                  : '佣金待核实，暂无法估算回本单量。'}
              付费投稿、印刷或让利前需确认报价和渠道许可。
            </p>
            <div className="splitTitle">
              <h2>目标客群</h2>
            </div>
            <p>
              {g.city} · {g.group ? '社会客群' : '校园客群'} · {g.kind}
            </p>
            <p>
              办理地 {g.applyCity || g.city} · 激活地{' '}
              {g.activationCity || g.city}
              {g.numberRegion && ' · 原号归属地 ' + g.numberRegion}
            </p>
            <p>{g.focus || '优先核对办理条件与首次支出。'}</p>
            <small>目标单量是你的计划，不代表成交预测。</small>
          </div>
        </div>
        <section className="panel dayEditor">
          <h2>
            每日安排 <small>确认前可编辑动作、渠道、物料和计划投入</small>
          </h2>
          {acts.map((a, i) => (
            <div className="line" key={a.date}>
              {dateLabel(a.date)}
              <input
                className="fill"
                aria-label={'第' + (i + 1) + '天动作'}
                value={a.title}
                onChange={(e) => update(i, { title: e.target.value })}
              />
              <select
                aria-label="当日渠道"
                value={a.channel}
                onChange={(e) => update(i, { channel: e.target.value })}
              >
                {g.channels.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              <select
                aria-label="动作入口"
                value={a.asset}
                onChange={(e) =>
                  update(i, { asset: e.target.value as Action['asset'] })
                }
              >
                {['素材', '答疑', '须知'].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              <label className="allocation">
                ¥{' '}
                <input
                  type="number"
                  min="0"
                  max={g.budget}
                  step="0.01"
                  aria-label={'第' + (i + 1) + '天投入（元）'}
                  value={a.cost ?? 0}
                  onChange={(e) => update(i, { cost: Number(e.target.value) })}
                />
              </label>
            </div>
          ))}
        </section>
        <div className="foot end">
          {g.start < day(now) && (
            <span className="warn">开始日期已过去，请返回修改。</span>
          )}
          <span className={over ? 'warn' : ''}>
            计划投入 {total / 100} / {g.budget} 元{over && '，超出预算'}
          </span>
          <button
            className="outline"
            onClick={() => go({ page: 'new', job: job.id })}
          >
            <ArrowLeft />
            返回修改
          </button>
          <button
            className="primary"
            disabled={
              g.start < day(now) ||
              over ||
              acts.some((a) => !a.title.trim() || (a.cost ?? 0) < 0)
            }
            onClick={() =>
              run('确认计划', async () => {
                await api('launch', { id: job.id, main, actions: acts })
                go({ page: 'execute', job: job.id })
              })
            }
          >
            确认并执行{g.days}天计划
            <ArrowRight />
          </button>
        </div>
      </>
    )
  return (
    <>
      <Heading title={g.name} caption={back}>
        <button className="link" onClick={() => go({ page: 'edit', id: o.id })}>
          {offerName(o)} · V{o.revision}
        </button>
      </Heading>
      <section className="panel runInfo">
        <img src={artwork(g.kind)} alt="" />
        <div className="fill">
          <h3>
            {g.city} · {g.kind}
          </h3>
          <p>
            {g.start} — {addDay(g.start, g.days - 1)}　·　
            {g.channels.join('、')}
          </p>
          <small>
            目标 {g.target} 单　·　预算 ¥{g.budget}　·　计划投入 ¥{total / 100}
          </small>
        </div>
        <div className="jobMeter">
          <b>
            {p.actions.filter((a) => a.done).length} / {g.days} 项完成
          </b>
          <progress
            max={g.days}
            value={p.actions.filter((a) => a.done).length}
          />
        </div>
      </section>
      <Adjustment job={job} />
      <section className="panel runTable">
        <h2>{g.days} 天推广计划</h2>
        {p.actions.map((a, i) => (
          <div
            key={a.date}
            className={'actionRow ' + (a.date === day(now) ? 'today' : '')}
          >
            <div className="line">
              <span className="actionDate">
                {dateLabel(a.date)}
                <small>
                  {a.date === day(now) ? '今天' : '第 ' + (i + 1) + ' 天'}
                </small>
              </span>
              <i
                className={
                  'tile ' +
                  (a.done
                    ? 'mint'
                    : a.asset === '答疑'
                      ? 'purple'
                      : a.asset === '素材'
                        ? ''
                        : 'orange')
                }
              >
                {a.done ? (
                  <Check />
                ) : a.asset === '素材' ? (
                  <Images />
                ) : a.asset === '答疑' ? (
                  <MessagesSquare />
                ) : (
                  <ClipboardCheck />
                )}
              </i>
              <div className="fill">
                <b>{a.title}</b>
                <small>
                  {a.channel} {a.cost ? ' · 计划投入 ' + a.cost + ' 元' : ''}{' '}
                  {a.note && ' · ' + a.note}
                </small>
              </div>
              {a.offer && a.offer !== p.main ? (
                <small>已完成 · 保留原政策记录</small>
              ) : (
                <>
                  <button className="link" onClick={() => visit(job, i)}>
                    {a.asset === '素材'
                      ? '去制作'
                      : a.asset === '须知'
                        ? '办理须知'
                        : '去答疑'}
                    <ArrowRight />
                  </button>
                  <button
                    className="outline"
                    onClick={() => {
                      select(i === index ? undefined : i)
                      setNote(a.note)
                    }}
                  >
                    {a.done ? (
                      <>
                        <Check />
                        已完成
                      </>
                    ) : (
                      '记录执行'
                    )}
                  </button>
                </>
              )}
            </div>
            {index === i && (
              <div className="row">
                <input
                  className="fill"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={300}
                  placeholder="执行备注（可选），不要填客户个人信息"
                />
                <button
                  className="primary"
                  onClick={() =>
                    run('记录执行', async () => {
                      await api('action', {
                        id: job.id,
                        index: i,
                        note,
                        done: !a.done,
                      })
                      select(undefined)
                    })
                  }
                >
                  {a.done ? '重新打开' : '标记完成'}
                </button>
              </div>
            )}
          </div>
        ))}
      </section>
      <p>物料由代理自行发布。执行备注仅记录任务进度。</p>
    </>
  )
}
