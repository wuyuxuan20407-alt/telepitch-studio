'use client'
import { useState } from 'react'
import {
  ArrowRight,
  ChevronLeft,
  ImagePlus,
  LockKeyhole,
  Plus,
  Search,
  Eye,
  EyeOff,
  ArrowDownUp,
  ClipboardList,
  Phone,
  ShieldCheck,
  AlertTriangle,
  FileText,
  RefreshCw,
} from 'lucide-react'
import { Heading, useWork, Tabs, useAssistantPage } from './workspace'
import { Sim } from './dashboard'
import { day, metrics, priceText, rows, samples } from '@/lib/shared'
import {
  kinds,
  showcasePolicies,
  kindOf,
  ordered,
  phone,
  port,
  reason,
  stateOf,
  policyHeads,
  offerName,
  sources,
  type Offer,
} from '@/lib/work'

export function Library() {
  const { go, open, space, now } = useWork()
  const [query, q] = useState(''),
    [kind, k] = useState(''),
    [status, setStatus] = useState(''),
    [ids, select] = useState<string[]>([]),
    [compare, toggle] = useState(false),
    [privateView, mask] = useState(
      () => sessionStorage.getItem('tp-mask-list') === '1',
    ),
    [order, sort] = useState(0)
  useAssistantPage({ ids })
  const applicable = space.offers.filter(
    (o) =>
      (!kind || kindOf(o.review.plan) === kind) &&
      (
        offerName(o) +
        o.vendor +
        (privateView ? priceText(o.review.plan) : o.excerpt)
      ).includes(query.trim()),
  )
  const states = ['当前政策', '已确认', '待核对', '需复核', '已过期', '已替代']
  const filtered = (s: string) =>
    applicable.filter((o) =>
      s ? stateOf(o, now) === s : o.status !== '已替代',
    )
  const results = filtered(status)
  if (order)
    results.sort(
      (a, b) =>
        order * (Number(a.review.plan.price) - Number(b.review.plan.price)),
    )
  const selected = ordered(
    space.offers.filter(
      (o) => ids.includes(o.id) && stateOf(o, now) === '已确认',
    ),
  )
  return (
    <>
      <Heading title="政策库">
        <button
          className="outline"
          aria-pressed={privateView}
          onClick={() => {
            sessionStorage.setItem('tp-mask-list', privateView ? '0' : '1')
            mask(!privateView)
          }}
        >
          {privateView ? <Eye /> : <EyeOff />}
          {privateView ? '显示佣金' : '隐藏佣金'}
        </button>
        <button className="primary" onClick={() => go({ page: 'edit' })}>
          <Plus />
          录入政策
        </button>
      </Heading>
      <section className="panel inventory">
        <div className="tabs statusTabs" aria-label="状态筛选">
          {states.map((s, i) => (
            <button
              key={s}
              aria-pressed={status === (i ? s : '')}
              onClick={() => setStatus(i ? s : '')}
            >
              {s}
              <em>{filtered(i ? s : '').length}</em>
            </button>
          ))}
        </div>
        <div className="row filters">
          <label className="search">
            <Search />
            <input
              type="search"
              aria-label="搜索套餐或上游"
              placeholder="搜索套餐或上游"
              value={query}
              onChange={(e) => q(e.target.value)}
            />
          </label>
          <select
            aria-label="业务筛选"
            value={kind}
            onChange={(e) => k(e.target.value)}
          >
            <option value="">全部业务</option>
            {kinds.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          {(kind || query || status || order !== 0) && (
            <button
              className="link"
              onClick={() => {
                k('')
                q('')
                setStatus('')
                sort(0)
              }}
            >
              重置
            </button>
          )}
          <small>
            <LockKeyhole />{' '}
            {privateView ? '列表已隐藏佣金，详情含内部信息' : '佣金仅内部可见'}
          </small>
        </div>
        <div className="scroll">
          <table className="library">
            <thead>
              <tr>
                <th></th>
                <th>套餐名称</th>
                <th>上游</th>
                <th
                  aria-sort={
                    !order ? 'none' : order === 1 ? 'ascending' : 'descending'
                  }
                >
                  <button
                    onClick={() => sort(order === 0 ? 1 : order === 1 ? -1 : 0)}
                  >
                    资费
                    <ArrowDownUp />
                  </button>
                </th>
                <th>代理佣金</th>
                <th>状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {results.map((o) => {
                const p = o.review.plan,
                  status = stateOf(o, now),
                  ok = status === '已确认',
                  on = ok && ids.includes(o.id)
                return (
                  <tr key={o.id} className={on ? 'selected' : ''}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={'选择' + offerName(o)}
                        checked={on}
                        disabled={!ok || (!on && selected.length >= 5)}
                        onChange={() =>
                          select(
                            on ? ids.filter((x) => x !== o.id) : [...ids, o.id],
                          )
                        }
                      />
                    </td>
                    <td>
                      <button className="planCell" onClick={() => open(o)}>
                        <Sim offer={o} />
                        <span>
                          <b>{offerName(o)}</b>
                          <small>{metrics(p) || '权益待核对'}</small>
                        </span>
                      </button>
                    </td>
                    <td>
                      {o.vendor}
                      <small>
                        {o.demo ? '示例 · ' : ''}V{o.revision}
                      </small>
                    </td>
                    <td data-label="资费">
                      <b>{p.price ? priceText(p) : '待核对'}</b>
                    </td>
                    <td data-label="佣金">
                      {privateView ? (
                        '••••'
                      ) : o.commission ? (
                        o.commission + ' 元'
                      ) : (
                        <span className="sub">待补</span>
                      )}
                    </td>
                    <td
                      className={
                        ok ? '' : status === '待核对' ? 'amber' : 'sub'
                      }
                    >
                      <span
                        className={
                          'stateTag ' +
                          (ok ? 'good' : status === '待核对' ? 'waiting' : '')
                        }
                      >
                        {status}
                      </span>
                    </td>
                    <td>
                      <button className="link" onClick={() => open(o)}>
                        {status === '待核对' ? '去核对' : '查看'}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {!results.length && (
          <div className="empty">
            <h2>
              {space.offers.length ? '当前条件下没有政策' : '录入第一份政策'}
            </h2>
            <p>核对资费、期限和办理条件后，即可选品。</p>
            <button
              className="outline"
              onClick={() => go({ page: 'edit', example: true })}
            >
              试用示例
            </button>
          </div>
        )}
        <div className="inventoryFoot">
          <span>共 {results.length} 款</span>
          <span>勾选已确认政策，可对比或创建推广任务</span>
        </div>
      </section>
      {selected.length > 0 && (
        <div className="selection">
          <div className="spread">
            <div className="fill">
              <h2>已选 {selected.length} 款 · 推广建议</h2>
              <p>
                {selected.some((t) => t.demo !== selected[0].demo)
                  ? '请分开选择示例和正式政策。'
                  : reason(selected[0], selected[1])}
              </p>
            </div>
            <div className="row">
              <button
                className="link"
                onClick={() => {
                  select([])
                  toggle(false)
                }}
              >
                清空选择
              </button>
              <button className="outline" onClick={() => toggle(!compare)}>
                {compare ? '收起对比' : '对比政策'}
              </button>
              <button
                className="primary"
                disabled={selected.some((t) => t.demo !== selected[0].demo)}
                onClick={() =>
                  go({ page: 'new', ids: selected.map((o) => o.id) })
                }
              >
                用所选政策创建任务
                <ArrowRight />
              </button>
            </div>
          </div>
          {compare &&
            selected.map((o) => (
              <div className="line" key={o.id}>
                <div className="fill">
                  <b>
                    {offerName(o)} · {priceText(o.review.plan)}
                  </b>
                  <p>
                    {metrics(o.review.plan)} ·{' '}
                    {o.review.plan.conditions.join('，')}
                  </p>
                  <small>
                    {o.vendor} ·{' '}
                    {privateView
                      ? '内部结算已隐藏'
                      : o.terms.filter((t) => t !== o.vendor).join('，') ||
                        '结算待核实'}
                  </small>
                </div>
              </div>
            ))}
        </div>
      )}
    </>
  )
}

function readImage(file: File) {
  return new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(Error('图片读取失败'))
    r.readAsDataURL(file)
  })
}
export function Editor() {
  const { space, nav, go, api, run, now, find, group, retire, setError } =
    useWork()
  const prev = find(nav.previous),
    view = find(nav.id)
  const initial = view || prev
  const [raw, write] = useState(
      view?.raw ??
        (prev
          ? [prev.excerpt, prev.extra].filter(Boolean).join('\n')
          : nav.example
            ? group
              ? port
              : phone
            : ''),
    ),
    [vendor, setVendor] = useState(
      initial?.vendor ?? (nav.example ? '渠道甲' : ''),
    ),
    [demo, setDemo] = useState(initial?.demo ?? !!nav.example)
  const [type, pick] = useState(
    initial ? sources.indexOf(initial.source) : nav.example && !group ? 1 : 0,
  )
  const [ids, setIds] = useState<string[]>(nav.id ? [nav.id] : []),
    [index, focus] = useState(0),
    [extra, fill] = useState(''),
    [checked, check] = useState(false),
    [image, show] = useState('')
  const items = ids.map(find).filter(Boolean) as Offer[],
    o = items[index],
    r = o?.review,
    locked = items.length > 0
  useAssistantPage({ id: o?.id, demo })
  const editable = o?.status === '待核对'
  const origin = o || prev
  const latest = origin && policyHeads(space.offers).get(origin.id)
  const superseded = latest && latest.id !== origin?.id
  const submit = () =>
    run('正在逐款核对政策', async () => {
      const keys = await api<string[]>('intake', {
        raw,
        vendor: vendor || '未注明上游',
        source: sources[type],
        demo,
        previous: prev?.id,
      })
      setIds(keys)
      focus(0)
      check(false)
      fill('')
    })
  const reset = () => {
    setIds([])
    check(false)
    focus(0)
    fill('')
    setError('')
  }
  function example(text: string, tab: number) {
    reset()
    pick(tab)
    setDemo(true)
    setVendor('渠道甲')
    write(text)
    show('')
  }
  return (
    <>
      <Heading
        title={locked ? '政策核对' : prev ? '更新政策' : '录入政策'}
        caption={
          <button onClick={() => go({ page: 'library' })}>
            <ChevronLeft />
            政策库
          </button>
        }
      >
        {locked && o && o.status !== '已替代' && (
          <button className="outline" onClick={() => retire(o)}>
            <RefreshCw />
            更新政策
          </button>
        )}
        {superseded ? (
          <button
            className="outline"
            onClick={() => go({ page: 'edit', id: latest.id })}
          >
            查看最新版 V{latest.revision}
          </button>
        ) : (
          o?.status === '已替代' && (
            <button
              className="outline"
              onClick={() => go({ page: 'edit', previous: o.id })}
            >
              录入新版
            </button>
          )
        )}
      </Heading>
      <div className={'two intake ' + (locked ? 'equal' : '')}>
        <div>
          <h2>
            <FileText /> 政策原文 {demo && <small>示例数据</small>}
          </h2>
          {locked ? (
            <p>
              {o.source} · {o.vendor} · {day(o.at)} · V{o.revision}
            </p>
          ) : (
            <>
              <Tabs
                values={sources}
                value={type}
                onChange={(v) => {
                  if (v === type) return
                  pick(v)
                  write('')
                  show('')
                  setDemo(prev?.demo ?? false)
                  setVendor('')
                }}
              />
              <label>
                上游渠道
                <input
                  maxLength={60}
                  value={vendor}
                  placeholder="例如渠道甲"
                  onChange={(e) => setVendor(e.target.value)}
                />
              </label>
            </>
          )}
          {type === 2 && !locked && (
            <label className="drop">
              <ImagePlus />
              上传清晰的政策截图 · JPG / PNG
              <small>单张不超过 8 MB，点击选择图片</small>
              <input
                aria-label="选择政策截图"
                type="file"
                accept="image/png,image/jpeg"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (!file) return
                  run('正在识别政策截图', async () => {
                    if (file.size > 8e6) throw Error('图片需小于 8 MB。')
                    const url = await readImage(file)
                    show(url)
                    write('')
                    write(
                      await api<string>('ocr', {
                        image: url,
                        mode: space.vision,
                      }),
                    )
                  })
                }}
              />
            </label>
          )}
          {image && locked && (
            <details open>
              <summary>核对截图与转录</summary>
              <img className="ocr" src={image} alt="政策原图" />
            </details>
          )}
          {locked ? (
            <div className="original">
              {o.raw}
              {o.extra && <p>已补充 · {o.extra}</p>}
            </div>
          ) : (
            <textarea
              className="source"
              aria-label="政策原文"
              rows={9}
              maxLength={6000}
              value={raw}
              onChange={(e) => write(e.target.value)}
              placeholder={
                type === 1
                  ? '把上游电话里提到的套餐、价格、权益和佣金写下来…'
                  : '每款一行，写明运营商、套餐类型、资费、权益和办理条件。最多五款。'
              }
            />
          )}
          {!locked && <div className="charCount">{raw.length} / 6000</div>}
          <small className="row">
            <LockKeyhole />
            {space.mode === '文本模型' ||
            (type === 2 && space.vision === '视觉模型')
              ? '原文或截图将发送到所配置的服务，请先脱敏。'
              : '仅本地核对，内部条款不进入对客物料。'}
          </small>
          {!locked && (
            <button
              className="primary wide section"
              disabled={!raw.trim() || !!superseded}
              onClick={submit}
            >
              解析政策
              <ArrowRight />
            </button>
          )}
          <small>政策文字、核对结果和任务保存在本机。原图仅供本次核对。</small>
          {locked &&
            o.excerpt !== o.raw.replace(/[ \t]/g, '').normalize('NFKC') && (
              <details open>
                <summary>本款提取片段</summary>
                <p>{o.excerpt}</p>
              </details>
            )}
        </div>
        {!r ? (
          <div>
            <h2>{type === 2 ? '截图识别' : '录入指南'}</h2>
            {type === 2 ? (
              <>
                <p>
                  {space.vision} ·
                  一次一张，最多五款。原图只在本次核对期间展示。请检查表头、权益周期和佣金归属。
                </p>
                <p>无法识别时，可手动转录到左侧再核对。</p>
                {image && <img className="ocr" src={image} alt="政策原图" />}
              </>
            ) : (
              <>
                <div className="entryGuide">
                  <b>套餐与资费</b>
                  <p>
                    写明运营商、套餐类型和付款方式。优惠价需写清持续多久、到期恢复多少钱。
                  </p>
                  <b>权益与限制</b>
                  <p>
                    区分每月和累计用量，保留首充、合约、激活地区和活动截止日。
                  </p>
                  <b>内部结算</b>
                  <p>
                    佣金紧跟对应套餐，结算要求单独成句。对客物料会排除这些信息。
                  </p>
                </div>
                {!prev && (
                  <details className="examples">
                    <summary>一键填入示例</summary>
                    {showcasePolicies.map(({ name, raw }) => (
                      <button
                        className="line wide"
                        key={name}
                        onClick={() => example(raw, 0)}
                      >
                        <i className="tile">
                          <FileText />
                        </i>
                        <div className="fill">
                          <b>{name}</b>
                          <small>海报演示同款 · 模拟政策</small>
                        </div>
                        <ArrowRight />
                      </button>
                    ))}
                    {[
                      [phone, '迎新电话通知', '一年版和两年版 · 两档佣金'],
                      [port, '携转政策', '社会客群 · 费用对比'],
                      [samples[0], '校园卡示例', '含内部佣金 · 缺少优惠时长'],
                      [samples[1], '返费陷阱示例', '含返费折算与夸张承诺'],
                    ].map(([v, name, hint], i) => (
                      <button
                        key={name}
                        className="line wide"
                        onClick={() => example(v, i ? 0 : 1)}
                      >
                        <i
                          className={
                            'tile ' + ['', 'mint', 'purple', 'orange'][i]
                          }
                        >
                          {
                            [
                              <Phone key="p" />,
                              <ClipboardList key="c" />,
                              <ShieldCheck key="s" />,
                              <AlertTriangle key="a" />,
                            ][i]
                          }
                        </i>
                        <div className="fill">
                          <b>{name}</b>
                          <small>{hint}</small>
                        </div>
                        <ArrowRight />
                      </button>
                    ))}
                  </details>
                )}
              </>
            )}
            {type === 2 && (
              <p>确认前逐项查看依据。数字识别有误时请修正原文后重新解析。</p>
            )}
          </div>
        ) : (
          <div>
            <h2>已识别 {items.length} 款套餐</h2>
            {items.length > 1 && (
              <Tabs
                values={items.map(
                  (t, i) =>
                    '第 ' +
                    (i + 1) +
                    ' 款' +
                    (t.status === '已确认' ? ' ✓' : ''),
                )}
                value={index}
                onChange={(i) => {
                  focus(i)
                  fill('')
                  check(false)
                  setError('')
                }}
              />
            )}
            <div className="facts">
              {Object.entries(rows(r.plan)).map(([k, v]) => (
                <details key={k}>
                  <summary>
                    <span>{k}</span>
                    <b>{v}</b>
                  </summary>
                  <p>{r.proof[k] || '请对照原文核实'}</p>
                </details>
              ))}
            </div>
            <div className="hint">
              <b>
                <LockKeyhole /> 内部结算　
                {o.commission ? o.commission + ' 元' : '金额待补'}
              </b>
              <small>{o.terms.join('，') || '未提供结算条款'}</small>
            </div>
            {r.blocks.length > 0 ? (
              <div className="warn">{r.blocks.join(' ')}</div>
            ) : editable && r.issues.length > 0 ? (
              <>
                <div className="warn">{r.issues.join(' ')}</div>
                <textarea
                  aria-label="补充政策原句"
                  value={extra}
                  onChange={(e) => fill(e.target.value)}
                  rows={3}
                  placeholder="请补充上游原话，仅用于当前款"
                />
                <button
                  className="primary"
                  disabled={!extra.trim()}
                  onClick={() =>
                    run('重新核对', async () => {
                      await api('supplement', {
                        id: o.id,
                        at: o.at,
                        extra: [o.extra, extra].filter(Boolean).join('\n'),
                      })
                      fill('')
                      check(false)
                    })
                  }
                >
                  补充并核对
                </button>
              </>
            ) : null}
          </div>
        )}
      </div>
      {o && (
        <div className="foot spread">
          {editable ? (
            <>
              <label className="tick">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!!(r.issues.length || r.blocks.length)}
                  onChange={(e) => check(e.target.checked)}
                />
                我已对照原文核对本款资费、权益和办理条件
              </label>
              <div className="row">
                <button
                  className="outline"
                  onClick={() => {
                    write(o.excerpt)
                    retire(o)
                  }}
                >
                  修正原文
                </button>
                <button
                  className="primary"
                  disabled={!checked || !!r.issues.length || !!r.blocks.length}
                  onClick={() =>
                    run('确认入库', async () => {
                      await api('confirm', {
                        id: o.id,
                        at: o.at,
                        confirmed: checked,
                      })
                      check(false)
                      const n = items.findIndex(
                        (t, i) => i !== index && t.status === '待核对',
                      )
                      if (n !== -1) focus(n)
                      else go({ page: 'library' })
                    })
                  }
                >
                  确认入库
                </button>
              </div>
            </>
          ) : (
            <>
              <b>
                {stateOf(o, now)} {o.confirmed && ' · ' + day(o.confirmed)}
              </b>
              {stateOf(o, now) === '已确认' && (
                <button
                  className="primary"
                  onClick={() => go({ page: 'new', ids: [o.id] })}
                >
                  创建营销任务
                </button>
              )}
            </>
          )}
        </div>
      )}
    </>
  )
}
