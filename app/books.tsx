'use client'
import { useState } from 'react'
import {
  ArrowRight,
  Plus,
  ReceiptText,
  ChartNoAxesCombined,
  ChevronRight,
} from 'lucide-react'
import {
  Heading,
  Tabs,
  useWork,
  useAssistantBindings,
  useAssistantPage,
} from './workspace'
import { Modal } from './modal'
import { addDay, offerName, dateLabel } from '@/lib/work'
import {
  blank,
  bookProducts,
  month,
  taskScope,
  yuan,
  cents,
  summarize,
  trend,
  states,
  problems,
  type Order,
  type Scope,
  type Book,
} from '@/lib/ledger'
import { day } from '@/lib/shared'
import { Analysis } from './commission'

const name = (o: Pick<Order, 'product' | 'revision'>) =>
  o.product + ' · V' + o.revision
const rate = (v: number | null) => (v === null ? '佣金待补' : yuan(v))
type Popup = { type: '登记' | '推广支出' | '处理' | '示例'; rows?: Order[] }
const headings = ['订单明细', '收支流水', '阶梯议价', '活动测算']
export function Monthly() {
  const { space, now, go } = useWork()
  const { demo, chooseDemo: toggle } = useAssistantBindings()
  const s = summarize(space.book ?? blank, month(day(now), demo))
  return (
    <section className="panel monthBar">
      <div className="row">
        <ChartNoAxesCombined />
        <h2>本月销量与佣金</h2>
        <select
          aria-label="首页统计范围"
          value={Number(demo)}
          onChange={(e) => toggle(e.target.value === '1')}
        >
          <option value="0">代理登记</option>
          <option value="1">示例数据</option>
        </select>
      </div>
      <span>
        报单 <b>{s.count}</b>
      </span>
      <span>
        有效 <b>{s.valid}</b>
      </span>
      <span>
        实收 <b>{yuan(s.received)}</b>
      </span>
      <span>
        待结 <b>{s.due} 单</b>
      </span>
      <span>
        净收益 <b>{yuan(s.net)}</b>
      </span>
      <button
        className="link"
        onClick={() => go({ page: 'ledger', example: demo })}
      >
        对账 <ArrowRight />
      </button>
    </section>
  )
}

function RecordForm({
  popup,
  scope,
  close,
  saved,
}: {
  popup: Popup
  scope: Scope
  close: () => void
  saved: (scope: Partial<Scope>) => void
}) {
  const { api, run, space, now, policies, busy, error, setError, go } =
    useWork()
  const today = day(now),
    rows = popup.rows ?? [],
    o = rows[0],
    single = rows.length === 1
  const offers = policies.filter((p) => p.demo === scope.demo)
  const initialJob = space.jobs.find((j) => j.id === scope.job)
  const [offer, pick] = useState(
    initialJob?.plan?.main ||
      offers.find((x) => x.id === scope.offer)?.id ||
      offers[0]?.id ||
      '',
  )
  const selected = offers.find((x) => x.id === offer)
  const [job, link] = useState(scope.job || '')
  const jobs = space.jobs.filter(
    (j) =>
      j.active &&
      j.demo === scope.demo &&
      (popup.type !== '登记' || j.plan?.main === offer),
  )
  const ledger = space.book ?? blank
  const task = jobs.find((j) => j.id === job)
  const versions =
    task && popup.type === '推广支出'
      ? Array.from(
          bookProducts(ledger, space.offers, scope.demo, task).values(),
        )
      : []
  const history = ledger.entries.filter((e) => e.order === o?.id && o)
  const receipt = history.find((e) => e.type === '到账')
  const [kind, choose] = useState<string>(
    popup.type === '处理' ? '核验' : popup.type,
  )
  const [token] = useState(() => crypto.randomUUID())
  const [date, when] = useState(today)
  const choices = [
    '核验',
    ...(rows.every((r) => r.status === '有效' && r.settlement === '未结佣')
      ? ['到账']
      : []),
    ...(single
      ? [
          '异常',
          ...(o.issue === '处理中' ? ['关闭'] : []),
          ...(o.issue !== '正常' ? ['赔付'] : []),
          ...(o.settlement === '已结佣' ? ['扣回'] : []),
          '推广支出',
        ]
      : []),
  ]
  const noOffer = kind === '登记' && !selected
  const [status, check] = useState<string>(
    o?.status === '待核验' ? '有效' : o?.status || '有效',
  )
  const reasons: Record<string, readonly string[]> = {
    到账: ['上游结佣', '补录到账'],
    扣回: ['上游扣回', '提前注销', '在网不达标', '投诉', '费用争议'],
    异常: problems,
    赔付: problems,
    推广支出: ['地推物料', '渠道推广', '活动投入', '其他推广支出'],
  }
  const hasAmount = ['到账', '扣回', '赔付', '推广支出'].includes(kind)
  const titles = {
    登记: '登记订单',
    推广支出: '记推广支出',
    处理: single ? '订单处理' : '批量处理',
    示例: '载入 42 单示例',
  }
  return (
    <Modal title={titles[popup.type]} close={close}>
      <form
        className="bookForm"
        onSubmit={(e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          const ids = rows.map((r) => r.id)
          const change = {
            type: kind,
            date,
            job: !o && job ? job : undefined,
            demo: scope.demo,
            offer: kind === '登记' ? offer : f.get('expenseOffer') || undefined,
            id: o?.id,
            ids,
            reason: f.get('reason'),
            amount: Number(f.get('amount')),
            status,
            count: Number(f.get('count')),
          }
          run('正在核对并保存', async () => {
            await api('ledger', { token, change })
            const taskView = job === scope.job && !o ? task : undefined
            saved(
              kind === '示例'
                ? { ...month(today, true), vendor: '', offer: '', job: '' }
                : taskView
                  ? {
                      ...scope,
                      from: date < scope.from ? date : scope.from,
                      to: date > scope.to ? date : scope.to,
                      offer: '',
                      vendor: '',
                    }
                  : kind === '登记'
                    ? {
                        ...scope,
                        from: date < scope.from ? date : scope.from,
                        to: date > scope.to ? date : scope.to,
                        vendor: selected!.vendor,
                        job: scope.job && job === scope.job ? job : undefined,
                        offer,
                      }
                    : kind === '推广支出' && !o
                      ? {
                          ...month(
                            date.slice(0, 7) === today.slice(0, 7)
                              ? today
                              : date,
                            scope.demo,
                          ),
                          offer: '',
                          vendor: '',
                          job: '',
                        }
                      : {},
            )
          })
        }}
      >
        {kind === '示例' ? (
          <p>
            载入独立的渠道甲联通一年版样例，共 42 单，36 单有效，28
            单已到账。仅写入示例账，可逐单练习，不计入正式统计。
          </p>
        ) : (
          <small>
            {scope.demo ? '示例数据' : '代理登记'} · 请勿填写客户身份信息
          </small>
        )}
        {o && (
          <>
            <div className="hint">
              {single ? o.id : rows.length + ' 单'} · {name(o)} · {o.vendor} ·{' '}
              {rate(o.rate)}
              {single && (
                <>
                  <br />
                  {o.date}　{o.status} / {o.settlement} / {o.issue}
                  {o.job && (
                    <div>
                      任务 · {space.jobs.find((j) => j.id === o.job)?.goal.name}
                    </div>
                  )}
                  {o.problems.length > 0 && <div>{o.problems.join('、')}</div>}
                  {history.map((e) => (
                    <div key={e.id}>
                      {e.date}　{e.type} {yuan(e.cents)} · {e.reason}
                    </div>
                  ))}
                </>
              )}
            </div>
            <label>
              操作
              <select
                value={kind}
                onChange={(e) => {
                  choose(e.target.value)
                  setError('')
                }}
              >
                {choices.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          </>
        )}
        {kind === '登记' && (
          <>
            {noOffer ? (
              <div className="hint">
                {initialJob
                  ? '当前任务政策已停用，请先更换政策。'
                  : '当前范围暂无已确认政策。'}
                <button
                  type="button"
                  className="link"
                  onClick={() => go({ page: 'library' })}
                >
                  去政策库
                </button>
              </div>
            ) : (
              <>
                <label>
                  上游与政策版本
                  <select
                    value={offer}
                    onChange={(e) => {
                      pick(e.target.value)
                      link('')
                    }}
                  >
                    {offers.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.vendor} · {offerName(v)} V{v.revision} ·{' '}
                        {v.id.slice(0, 5)}
                      </option>
                    ))}
                  </select>
                </label>
                <small>
                  每单佣金{' '}
                  {selected?.commission
                    ? yuan(cents(Number(selected.commission)))
                    : '待补'}{' '}
                  · 保存快照，后续更新政策不改账
                </small>
                <label>
                  报单数量
                  <input
                    name="count"
                    required
                    type="number"
                    min={1}
                    max={500}
                    defaultValue={1}
                  />
                </label>
                <small>逐单分配唯一编号，默认待核验。单次最多 500 单。</small>
              </>
            )}
          </>
        )}
        {!o && ['登记', '推广支出'].includes(kind) && !noOffer && (
          <label>
            关联任务
            <select value={job} onChange={(e) => link(e.target.value)}>
              <option value="">
                {kind === '推广支出' ? '未分摊 · 仅计总账' : '不关联'}
              </option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.goal.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {kind === '推广支出' && !o && task && (
          <label>
            支出归属政策
            <select
              key={task.id + versions.map((v) => v.offer).join()}
              name="expenseOffer"
              required
              defaultValue={versions.length === 1 ? versions[0].offer : ''}
            >
              {versions.length !== 1 && (
                <option value="">请选择支出发生时的政策</option>
              )}
              {versions.map((v) => (
                <option key={v.offer} value={v.offer}>
                  {v.vendor} · {name(v)} · {v.offer.slice(0, 5)}
                  {task.plan?.main === v.offer ? '（当前）' : '（历史）'}
                </option>
              ))}
            </select>
            {versions.length > 1 && (
              <small>补录旧支出时，请按实际归属选择上游和版本。</small>
            )}
          </label>
        )}
        {kind === '核验' && (
          <label>
            业务状态
            <select value={status} onChange={(e) => check(e.target.value)}>
              {states.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
            <small>核验不改变已发生的收支。核验有效后可登记到账。</small>
          </label>
        )}
        {hasAmount && (
          <label>
            {kind === '到账'
              ? '每单实际到账'
              : kind === '扣回'
                ? '整笔扣回'
                : kind === '赔付'
                  ? '实际赔付'
                  : '实际推广支出'}
            （元）
            <input
              key={kind}
              name="amount"
              type="number"
              required
              min=".01"
              step=".01"
              max="10000000"
              readOnly={kind === '扣回'}
              defaultValue={
                kind === '扣回' && receipt
                  ? receipt.cents / 100
                  : kind === '到账' && o?.rate
                    ? o.rate / 100
                    : ''
              }
            />
          </label>
        )}
        {reasons[kind] && (
          <label>
            原因
            <select name="reason" key={kind}>
              {reasons[kind].map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
        )}
        {kind === '异常' && <small>登记异常不会自动作废、扣回或赔付。</small>}
        {(hasAmount || kind === '登记') && !noOffer && (
          <label>
            {kind === '登记' ? '报单日期' : '实际发生日期'}
            <input
              type="date"
              required
              value={date}
              min={o?.date || '2000-01-01'}
              max={today}
              onChange={(e) => when(e.target.value)}
            />
          </label>
        )}
        {error && (
          <div className="warn" role="alert">
            {error}
          </div>
        )}
        <div className="row end">
          <button type="button" className="outline" onClick={close}>
            取消
          </button>
          <button className="primary" disabled={noOffer || !!busy}>
            {busy || (kind === '示例' ? '确认载入' : '确认' + kind)}
          </button>
        </div>
      </form>
    </Modal>
  )
}

export function Books() {
  const { space, now, nav, setError } = useWork()
  const today = day(now),
    book = space.book ?? blank
  const [scope, update] = useState<Scope>(() => {
    const task = space.jobs.find((j) => j.id === nav.job)
    return task
      ? taskScope(task, book, today)
      : { ...month(today, !!nav.example), offer: nav.id }
  })
  useAssistantPage({ scope })
  const [days, length] = useState(7),
    [tab, switchTab] = useState(0),
    [popup, open] = useState<Popup>(),
    [hint, say] = useState('')
  const [selection, select] = useState<string[]>([]),
    [query, search] = useState(''),
    [filter, restrict] = useState('全部状态')
  const [page, next] = useState(0)
  function reset() {
    select([])
    search('')
    restrict('全部状态')
    next(0)
    say('')
  }
  function change(s: Scope) {
    reset()
    update(s)
  }
  function close() {
    open(undefined)
    setError('')
  }
  const task = space.jobs.find((j) => j.id === scope.job)
  const products = bookProducts(book, space.offers, scope.demo, task)
  const all = Array.from(products.values())
  const vendors = Array.from(new Set(all.map((o) => o.vendor)))
  const offers = all.filter((o) => !scope.vendor || o.vendor === scope.vendor)
  const summary = summarize(book, scope)
  const filtered = summary.orders.filter(
    (o) =>
      [o.id, o.product, o.vendor]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      (filter === '全部状态' ||
        [o.status, o.issue, o.settlement].some((v) => v === filter) ||
        (filter === '预计待结' &&
          o.status === '有效' &&
          o.settlement === '未结佣')),
  )
  const chosen = filtered.filter((o) => selection.includes(o.id))
  const invalid =
    scope.from > scope.to || !scope.from || !scope.to || scope.to > today
  const switches = (i: number) => {
    reset()
    switchTab(i)
  }
  const fixture = book.orders.filter(
    (o) => o.demo === scope.demo && o.offer === 'sample-unicom-330',
  )
  return (
    <div className="books">
      <Heading
        title="销量与佣金"
        caption="全部客群 · 北京时间 · 以代理登记为准"
      >
        <button className="outline" onClick={() => open({ type: '推广支出' })}>
          <ReceiptText />
          记推广支出
        </button>
        <button className="primary" onClick={() => open({ type: '登记' })}>
          <Plus />
          登记订单
        </button>
      </Heading>
      <div className="bookControls">
        <Tabs
          values={['代理登记', '示例数据']}
          value={Number(scope.demo)}
          onChange={(v) => change(month(today, !!v))}
        />
        <select
          aria-label="筛选上游"
          value={scope.vendor || ''}
          onChange={(e) =>
            change({ ...scope, vendor: e.target.value, offer: '' })
          }
        >
          <option value="">全部上游</option>
          {vendors.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
        <select
          aria-label="筛选产品版本"
          value={scope.offer || ''}
          onChange={(e) => change({ ...scope, offer: e.target.value })}
        >
          <option value="">{task ? '全部版本' : '全部产品'}</option>
          {offers.map((o) => (
            <option value={o.offer} key={o.offer}>
              {name(o)} · {o.vendor} ·{' '}
              {o.offer.startsWith('sample-') ? '演示' : o.offer.slice(0, 5)}
              {task && (task.plan?.main === o.offer ? '（当前）' : '（历史）')}
            </option>
          ))}
        </select>
        <div className="row">
          <input
            aria-label="统计开始"
            type="date"
            max={today}
            value={scope.from}
            onChange={(e) => change({ ...scope, from: e.target.value })}
          />{' '}
          至{' '}
          <input
            aria-label="统计结束"
            type="date"
            max={today}
            value={scope.to}
            onChange={(e) => change({ ...scope, to: e.target.value })}
          />
        </div>
        <button
          className="link"
          onClick={() => change(month(today, scope.demo))}
        >
          本月全部
        </button>
        {scope.demo && !fixture.length && (
          <button className="link" onClick={() => open({ type: '示例' })}>
            载入 42 单示例
          </button>
        )}
        {!!fixture.length && (
          <button
            className="link"
            onClick={() => {
              const end = fixture.reduce(
                (d, o) => (d > o.date ? d : o.date),
                '',
              )
              change({
                ...month(end, true),
                offer: fixture[0].offer,
                vendor: fixture[0].vendor,
              })
            }}
          >
            查看 42 单示例
          </button>
        )}
      </div>
      {task && (
        <p className="hint">
          仅看任务 · {task.goal.name}　
          <button
            className="link"
            onClick={() => change(taskScope(task, book, today))}
          >
            查看任务全期及全部版本
          </button>
          　
          <button
            className="link"
            onClick={() => change(month(today, scope.demo))}
          >
            清除筛选
          </button>
        </p>
      )}
      {hint && (
        <p role="status" className="bookSaved">
          {hint}
        </p>
      )}
      {invalid ? (
        <p className="warn">请选择完整且不晚于今天的统计区间。</p>
      ) : (
        <>
          <Overview
            book={book}
            scope={scope}
            summary={summary}
            days={days}
            length={length}
          />
          <section className="panel">
            <Tabs values={headings} value={tab} onChange={switches} />
            {tab === 0 ? (
              <>
                <div className="bookControls">
                  <input
                    type="search"
                    value={query}
                    placeholder="搜索编号、产品或上游"
                    onChange={(e) => {
                      search(e.target.value)
                      next(0)
                      select([])
                    }}
                  />
                  <select
                    aria-label="订单状态"
                    value={filter}
                    onChange={(e) => {
                      restrict(e.target.value)
                      next(0)
                      select([])
                    }}
                  >
                    {[
                      '全部状态',
                      ...states,
                      '预计待结',
                      '未结佣',
                      '已结佣',
                      '已扣回',
                      '处理中',
                      '已关闭',
                    ].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                  <button
                    className="outline"
                    disabled={
                      !chosen.length ||
                      chosen.length > 500 ||
                      chosen.some((r) => r.offer !== chosen[0].offer)
                    }
                    onClick={() => open({ type: '处理', rows: chosen })}
                  >
                    批量处理 {chosen.length || ''}
                  </button>
                  {chosen.some((r) => r.offer !== chosen[0].offer) && (
                    <small>请按同一产品版本处理</small>
                  )}
                  <small>共 {filtered.length} 单</small>
                </div>
                <Orders
                  rows={filtered.slice(page * 20, page * 20 + 20)}
                  selection={selection}
                  select={select}
                  onOpen={(o) => open({ type: '处理', rows: [o] })}
                />
                {filtered.length > 20 && (
                  <div className="row end">
                    <button disabled={!page} onClick={() => next(page - 1)}>
                      上一页
                    </button>
                    {page + 1} / {Math.ceil(filtered.length / 20)}
                    <button
                      disabled={(page + 1) * 20 >= filtered.length}
                      onClick={() => next(page + 1)}
                    >
                      下一页
                    </button>
                  </div>
                )}
                {!filtered.length && (
                  <div className="quiet">
                    暂无匹配订单。
                    {!scope.demo && (
                      <button
                        className="link"
                        onClick={() => change(month(today, true))}
                      >
                        查看独立示例账
                      </button>
                    )}
                  </div>
                )}
              </>
            ) : tab === 1 ? (
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      {['实际发生日', '类型', '金额', '归属', '原因'].map(
                        (t) => (
                          <th key={t}>{t}</th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {summary.entries.map((e) => (
                      <tr key={e.id}>
                        <td>{e.date}</td>
                        <td>{e.type}</td>
                        <td>
                          {e.type === '到账' ? '+' : '−'}
                          {yuan(e.cents)}
                        </td>
                        <td>
                          {e.order ? (
                            <button
                              className="link"
                              onClick={() =>
                                open({
                                  type: '处理',
                                  rows: [
                                    book.orders.find((o) => o.id === e.order)!,
                                  ],
                                })
                              }
                            >
                              {e.order}
                            </button>
                          ) : (
                            <>
                              {space.jobs.find((j) => j.id === e.job)?.goal
                                .name || '未分摊'}
                              {e.offer && products.has(e.offer) && (
                                <small>
                                  {e.vendor} · {name(products.get(e.offer)!)} ·{' '}
                                  {e.offer.slice(0, 5)}
                                </small>
                              )}
                            </>
                          )}
                        </td>
                        <td>{e.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!summary.entries.length && (
                  <p className="quiet">所选期间暂无实际收支。</p>
                )}
              </div>
            ) : (
              <Analysis
                key={JSON.stringify(scope) + tab}
                summary={summary}
                scope={scope}
                activityMode={tab === 3}
                choose={(o) =>
                  change({
                    ...scope,
                    vendor: o.vendor,
                    offer: o.offer,
                    job: '',
                  })
                }
              />
            )}
          </section>
        </>
      )}
      {popup && (
        <RecordForm
          popup={popup}
          scope={scope}
          close={close}
          saved={(patch) => {
            close()
            switches(popup.type === '推广支出' ? 1 : 0)
            update({
              ...scope,
              ...patch,
            })
            say(
              '已保存到' +
                (scope.demo ? '示例账' : '代理登记') +
                '，请按当前统计日期核对。',
            )
          }}
        />
      )}
    </div>
  )
}
function Orders({
  rows,
  selection,
  select,
  onOpen,
}: {
  rows: Order[]
  selection: string[]
  select: (v: string[]) => void
  onOpen: (v: Order) => void
}) {
  const all = rows.length > 0 && rows.every((o) => selection.includes(o.id))
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            <th>
              <input
                type="checkbox"
                checked={all}
                aria-label="全选本页"
                onChange={() =>
                  select(
                    all
                      ? selection.filter((id) => !rows.some((o) => o.id === id))
                      : Array.from(
                          new Set([...selection, ...rows.map((o) => o.id)]),
                        ),
                  )
                }
              />
            </th>
            {[
              '编号 / 报单日',
              '产品 / 上游',
              '约定佣金',
              '核验',
              '结算',
              '异常',
              '',
            ].map((t) => (
              <th key={t}>{t}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((o) => (
            <tr key={o.id}>
              <td>
                <input
                  type="checkbox"
                  aria-label={'选择' + o.id}
                  checked={selection.includes(o.id)}
                  onChange={() =>
                    select(
                      selection.includes(o.id)
                        ? selection.filter((id) => id !== o.id)
                        : [...selection, o.id],
                    )
                  }
                />
              </td>
              <td>
                {o.id}
                <small>{o.date}</small>
              </td>
              <td>
                {name(o)}
                <small>{o.vendor}</small>
              </td>
              <td>{rate(o.rate)}</td>
              <td>
                <span
                  className={'stateTag ' + (o.status === '有效' ? 'good' : '')}
                >
                  {o.status}
                </span>
              </td>
              <td>{o.settlement}</td>
              <td className={o.issue === '处理中' ? 'dangerText' : ''}>
                {o.issue}
              </td>
              <td>
                <button className="link" onClick={() => onOpen(o)}>
                  处理 <ChevronRight />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
function Overview({
  book,
  scope,
  summary: s,
  days,
  length,
}: {
  book: Book
  scope: Scope
  summary: ReturnType<typeof summarize>
  days: number
  length: (v: number) => void
}) {
  const values = trend(book, scope, days),
    peak = Math.max(1, ...values.map((d) => d.count))
  return (
    <section className="panel summaryBook">
      <div className="bookStats">
        <div>
          <small>报单 / 有效</small>
          <b>
            {s.count} / {s.valid}
          </b>
          待核验 {s.pending} · 无效 {s.invalid}
        </div>
        <div>
          <small>预计待结 · {s.due} 单</small>
          <b>{s.unknown === s.due && s.unknown ? '待补' : yuan(s.estimate)}</b>
          {s.unknown ? '另有 ' + s.unknown + ' 单待补佣金' : '仅有效未结佣单'}
        </div>
        <div>
          <small>期间实收</small>
          <b>{yuan(s.received)}</b>该批已结 {s.settled} · 扣回 {s.reversed}
        </div>
        <div>
          <small>期间净收益</small>
          <b>{yuan(s.net)}</b>仅计实际收支
        </div>
      </div>
      <div className="chartSplit">
        <div>
          <div className="spread">
            <h3>
              报单与有效单 <small>截至 {scope.to}</small>
            </h3>
            <Tabs
              values={['近 7 天', '近 30 天']}
              value={days === 7 ? 0 : 1}
              onChange={(v) => length(v ? 30 : 7)}
            />
          </div>
          <div className="bars">
            {values.map((d, i) => (
              <div
                key={d.date}
                title={d.date + ' 报单 ' + d.count + ' · 有效 ' + d.valid}
              >
                <i style={{ height: (d.count / peak) * 75 + '%' }}>
                  <em
                    style={{ height: (d.valid / (d.count || 1)) * 100 + '%' }}
                  />
                  {!!d.count && <b>{d.count}</b>}
                </i>
                <small>
                  {days === 7 || i % 6 === 0 ? dateLabel(d.date) : ''}
                </small>
              </div>
            ))}
          </div>
          <small>浅蓝为报单，深蓝为有效单。按报单日统计当前状态。</small>
        </div>
        <div className="reconcile">
          <h3>收支与异常</h3>
          <span>
            扣回 {yuan(s.returned)}　赔付 {yuan(s.paid)}　推广 {yuan(s.spent)}
          </span>
          <span>
            处理中 {s.open} 单　投诉 {s.complaints} 单　投诉率 {s.complaintRate}
          </span>
          <small>
            收支按实际发生日统计，预算和试算不扣款。
            {s.excluded ? '未分摊支出仅在总账显示。' : ''}
          </small>
        </div>
      </div>
    </section>
  )
}
