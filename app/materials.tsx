'use client'
import { useState, useRef, useEffect } from 'react'
import { Gallery } from './gallery'
import { Back, SavedWork } from './piece'
import { FreeStudio } from './free-studio'
import {
  DraftTime,
  useCreativeSource,
  type CreativeSource,
} from './assistant-creative'
import { Modal } from './modal'
import { Sim } from './dashboard'
import {
  Download,
  Copy,
  QrCode,
  RefreshCw,
  ArrowRight,
  ArrowLeft,
  LockKeyhole,
  MessageCircleQuestion,
  ShieldCheck,
  FileCheck2,
} from 'lucide-react'
import { Heading, Tabs, useWork, useAssistantPage } from './workspace'
import { day, metrics, priceText, reminder } from '@/lib/shared'
import {
  assessSwitch,
  formatOf,
  formats,
  isPort,
  offerName,
  outlines,
  type Offer,
  type Material,
  type Answer,
} from '@/lib/work'
import { forTheme, themes, localWords, type Theme } from '@/lib/themes'
import { compose } from '@/lib/draw'
import { noticeImage } from '@/lib/notice'
import { validateQR } from '@/lib/qr'
import Preview from './preview'
import { DemoLink } from './demo-link'

function download(url: string, name: string) {
  const link = document.createElement('a')
  link.href = url
  link.download = name + '.png'
  link.click()
}
function Selection({ o }: { o?: Offer }) {
  const { go, nav, policies, job } = useWork()
  return (
    <div className="row selects">
      {job && (
        <button
          className="link"
          onClick={() => go({ page: 'execute', job: job.id })}
        >
          <ArrowLeft />
          返回计划
        </button>
      )}
      {!o && <span>当前没有可用政策，请先核对或重新选择。</span>}
      {o && (
        <span className="policyPrefix">
          <Sim offer={o} />
          当前政策
        </span>
      )}
      {policies.length > 0 && (
        <select
          disabled={!!job || !!nav.creative}
          aria-label="当前政策"
          value={o?.id || ''}
          onChange={(e) => go({ ...nav, id: e.target.value })}
        >
          <option value="" disabled>
            选择政策
          </option>
          {policies.map((x) => (
            <option key={x.id} value={x.id}>
              {offerName(x)} · {x.vendor} · V{x.revision}
            </option>
          ))}
        </select>
      )}
      {o && <span className="stateTag good">已确认</span>}
      {o?.demo && <small>示例</small>}
      {!job && (
        <button className="link" onClick={() => go({ page: 'library' })}>
          政策库
          <ArrowRight />
        </button>
      )}
    </div>
  )
}
function ProductFacts({ o }: { o: Offer }) {
  const p = o.review.plan
  return (
    <div className="productFacts">
      <h3 className="prodTitle">
        <Sim offer={o} />
        {offerName(o)}
      </h3>
      <dl>
        {[
          ['资费', priceText(p)],
          ['权益', metrics(p)],
          ['办理条件', p.conditions.join('，') || '暂未提供，请核实'],
          ['有效期', p.period || '未注明'],
          ['政策版本', 'V' + o.revision + ' · ' + day(o.at)],
        ].map(([label, detail]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{detail}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
function current(list: Offer[], group: number, id?: string) {
  return id
    ? list.find((o) => o.id === id)
    : list.find((o) =>
        group ? isPort(o.review.plan) : o.review.plan.kind === '校园卡',
      ) || list[0]
}
export function Studio() {
  const { nav, policies, group, go } = useWork()
  const o = current(policies, group, nav.view === 'reuse' ? undefined : nav.id)
  const { source, error } = useCreativeSource(o)
  if (!nav.view || nav.view === 'gallery') return <Gallery />
  if (nav.creative && !source) {
    const problem = !o || !nav.id ? '简报关联的政策已不可用。' : error
    return (
      <>
        <Heading title="创意简报" caption={<Back />} />
        {problem ? (
          <div className="warn" role="alert">
            {problem}
            <button className="link" onClick={() => go({ page: 'studio' })}>
              返回工坊
            </button>
          </div>
        ) : (
          <p role="status">核对政策与创意简报…</p>
        )}
      </>
    )
  }
  if (!o)
    return (
      <>
        <Heading
          title={nav.view === 'free' ? 'AI 自由创作' : '创意工坊'}
          caption={<Back />}
        >
          <DemoLink />
        </Heading>
        <Selection />
        {!policies.length && (
          <div className="panel">
            <h2>先确认一款政策</h2>
            <p>
              海报的资费和办理条件从政策库读取。可以用示例政策体验完整流程。
            </p>
            <button className="primary" onClick={() => go({ page: 'edit' })}>
              录入政策
            </button>
          </div>
        )}
      </>
    )
  if (nav.view === 'free')
    return <FreeStudio key={o.id} o={o} source={source} />
  if (nav.view === 'work' || nav.view === 'reuse') return <SavedWork o={o} />
  return <Canvas key={o.id} o={o} source={source} />
}
function Canvas({ o, source }: { o: Offer; source?: CreativeSource }) {
  const { run, api, job, nav, busy, retire, go, now, space } = useWork()
  const models = space.models!
  const paid = !source && models.selected.image !== 'local'
  const image = models.image.find((v) => v.id === models.selected.image)
  const [confirmPaid, askPaid] = useState(false)
  const p = o.review.plan,
    id = o.id,
    act = job?.plan?.actions[nav.index ?? 0]
  const [theme, change] = useState<Theme>(
    source?.draft.theme ??
      nav.theme ??
      (p.kind === '校园卡'
        ? 'campus'
        : p.kind === '流量卡'
          ? 'tech'
          : 'business'),
  )
  const [material, set] = useState<Material>(),
    [retry, keepForRetry] = useState<Material>(),
    [picture, show] = useState(''),
    [channel, select] = useState(
      source
        ? formats.indexOf(source.draft.format)
        : formatOf(act?.channel || '朋友圈'),
    )
  const [qr, setQr] = useState<HTMLCanvasElement>(),
    [pending, confirm] = useState<HTMLCanvasElement>(),
    [approved, approve] = useState(false),
    [notice, say] = useState('')
  const file = useRef<HTMLInputElement>(null),
    stage = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!notice) return
    const timeout = setTimeout(() => say(''), 4000)
    return () => clearTimeout(timeout)
  }, [notice])
  const [saved, markSaved] = useState<string[]>([])
  const active = material && forTheme(material, theme, p)
  const [draft, preview] = useState<{ src?: string; error?: string }>({})
  const today = day(now)
  // The unexportable layout preview is entirely local. No automatic model calls.
  useEffect(() => {
    if (material) return
    let current = true
    preview({})
    compose(p, {
      ...localWords(theme, p),
      theme,
      date: today,
      copy: '',
      bg: '',
      version: 'preview',
      demo: o.demo,
    })
      .then((src) => {
        if (current) preview({ src })
      })
      .catch(() => {
        if (current)
          preview({ error: '暂时无法显示完整排版，请核对文字长度与字体。' })
      })
    return () => {
      current = false
    }
  }, [theme, material, today, id])
  const verify = () => (source ? source.verify() : api('verify', { id }))
  async function paint(m: Material, t: Theme, code?: HTMLCanvasElement) {
    const current = forTheme(m, t, p)
    let pic = ''
    try {
      pic = await compose(p, current, code)
    } catch (e) {
      if (!current.bg) throw e
      m = { ...m, bg: '', imageModel: '底图加载失败，已用本地预设' }
      pic = await compose(p, forTheme(m, t, p), code)
    }
    await verify()
    set(m)
    show(pic)
    change(t)
    setQr(code)
    say('')
  }
  const create = () =>
    run(retry ? '正在重试排版与核验' : '正在生成海报与渠道文案', async () => {
      askPaid(false)
      if (source) await source.verify()
      const m =
        retry ??
        (await api<Material>(
          'create',
          {
            id,
            theme,
            board: source?.draft.board.id,
            job: job?.id,
            index: nav.index,
            channel: source?.draft.format ?? formats[channel],
          },
          source
            ? { text: 'local', vision: 'local', image: 'local' }
            : undefined,
        ))
      // The response may already have incurred a model charge. Only keep the
      // clean material, so replacing a QR cannot resurrect a cached overlay.
      try {
        await paint(m, theme, qr)
      } catch (e) {
        keepForRetry(m)
        throw e
      }
      keepForRetry(undefined)
      approve(false)
    })
  const start = () => {
    if (paid && !retry) askPaid(true)
    else void create()
  }
  const swap = (t: Theme) => {
    if (t !== theme) {
      if (!material) change(t)
      else run('切换模板', () => paint(material, t, qr))
    }
  }
  return (
    <>
      <Heading
        title={act ? act.channel + '宣传素材' : '创意工坊'}
        caption={<Back />}
      >
        <DemoLink />
        <button className="outline" onClick={() => retire(o)}>
          <RefreshCw />
          更新政策
        </button>
        {material ? (
          <button
            className="primary"
            disabled={!picture || !!pending || (!!active?.bg && !approved)}
            onClick={() =>
              run('核实政策版本', async () => {
                await verify()
                download(
                  picture,
                  themes[theme].name +
                    '-' +
                    material.date +
                    '-' +
                    material.version.slice(0, 8),
                )
                say('下载已发起。' + reminder)
              })
            }
          >
            <Download />
            下载 PNG
          </button>
        ) : (
          <button className="primary" onClick={start}>
            {retry ? '重试排版与核验' : '生成海报与文案'}
            <ArrowRight />
          </button>
        )}
      </Heading>
      {confirmPaid && (
        <Modal title="确认付费生图？" close={() => askPaid(false)}>
          <p>
            本次用 {image?.label ?? models.selected.image} 生成 1
            张底图，按服务商实际调用计费。
          </p>
          <div className="row end">
            <button className="outline" onClick={() => askPaid(false)}>
              取消
            </button>
            <button
              className="primary"
              disabled={!image || !!busy}
              onClick={create}
            >
              确认生成 1 张
            </button>
          </div>
        </Modal>
      )}
      <Selection o={o} />
      {source && (
        <p className="hint">
          {source.draft.channel} · 推荐「{themes[source.draft.theme].name}
          」。本页使用本地底图与文案，不调用在线模型。
          <DraftTime draft={source.draft} />
        </p>
      )}
      <div className="studio">
        <Preview
          picture={picture}
          draft={draft.src}
          stage={stage}
          old={false}
          theme={theme}
          busy={busy}
          onChange={swap}
        />
        <div className="tools">
          {retry && (
            <p className="warn">
              生成结果已保留，在本页重试排版与核验不会重新调用模型。
            </p>
          )}
          {material && (
            <div className="spread">
              <small>
                {material.textModel} ·{' '}
                {theme === material.theme ? material.imageModel : '本地预设'}
              </small>
              <button
                className="link"
                disabled={!!pending || !!busy}
                onClick={start}
              >
                {retry ? '重试排版与核验' : '重新生成'}
              </button>
            </div>
          )}
          {material && active && (
            <div className="row">
              <button
                className="outline"
                disabled={
                  !!pending ||
                  (!!active.bg && !approved) ||
                  saved.includes(material.version + theme)
                }
                onClick={() =>
                  run('保存作品', async () => {
                    if (source) await source.verify()
                    await api('saveWork', {
                      id,
                      board: source?.draft.board.id,
                      version: material.version,
                      theme,
                      local: !active.bg,
                      approved,
                    })
                    markSaved([...saved, material.version + theme])
                    say('已保存至我的作品，个人码仍仅在此页显示。')
                  })
                }
              >
                {saved.includes(material.version + theme)
                  ? '已保存'
                  : '保存作品'}
              </button>
              <button
                className="link"
                onClick={() => go({ page: 'studio', view: 'gallery', tab: 1 })}
              >
                我的作品
              </button>
            </div>
          )}
          {active?.bg && (
            <div className="artCheck">
              <label className="tick">
                <input
                  type="checkbox"
                  checked={approved}
                  onChange={(e) => approve(e.target.checked)}
                />
                已核对底图无字、无遮挡，如有人物，手臂和手指自然
              </label>
              <button
                className="link"
                onClick={() =>
                  run('换用预设', () =>
                    paint(
                      { ...material!, bg: '', imageModel: '本地预设' },
                      theme,
                      qr,
                    ),
                  )
                }
              >
                切换本地预设
              </button>
            </div>
          )}
          {material ? (
            <>
              <div className="spread">
                <h2>渠道文案</h2>
                <button
                  className="link"
                  onClick={() =>
                    run('核实政策版本', async () => {
                      await verify()
                      await navigator.clipboard.writeText(
                        material.copies[channel],
                      )
                      say('文案已复制。')
                    })
                  }
                >
                  <Copy />
                  复制文案
                </button>
              </div>
              <Tabs
                values={formats}
                value={channel}
                onChange={(i) => {
                  select(i)
                  say('')
                }}
              />
              <div className="copy">{material.copies[channel]}</div>
              <input
                hidden
                type="file"
                accept="image/jpeg,image/png"
                ref={file}
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (f)
                    run('本地检查微信码', async () => {
                      confirm(undefined)
                      if (qr) {
                        setQr(undefined)
                        show('')
                        await paint(material, theme)
                      }
                      confirm(await validateQR(f))
                    })
                }}
              />
              <div className="line qrLine">
                <button onClick={() => file.current?.click()}>
                  <QrCode />
                  {qr || pending ? '替换' : '添加本人微信码'}
                </button>
                {(qr || pending) && (
                  <button
                    className="link"
                    onClick={() =>
                      run('清除个人码', async () => {
                        confirm(undefined)
                        if (qr) {
                          setQr(undefined)
                          show('')
                          await paint(material, theme)
                        }
                      })
                    }
                  >
                    清除
                  </button>
                )}
              </div>
              {pending && (
                <div className="row">
                  <img
                    width={95}
                    src={pending.toDataURL()}
                    alt="待确认个人码"
                  />
                  <button
                    className="link fill"
                    onClick={() =>
                      run('合成个人码', async () => {
                        await paint(material, theme, pending)
                        confirm(undefined)
                      })
                    }
                  >
                    确认是本人微信个人码并贴入
                  </button>
                </div>
              )}
              <small>
                {qr || pending
                  ? '导出后会公开此码，请用微信试扫并核对身份。'
                  : '仅支持个人加好友码 JPG / PNG，浏览器内合成，不上传。'}
              </small>
              <div className="spread section">
                <button
                  className="link"
                  onClick={() => go({ ...nav, page: 'sales', tab: 2, id })}
                >
                  查看办理须知
                  <ArrowRight />
                </button>
              </div>
              <small>{reminder}</small>
              {notice && (
                <div role="status" className="hint">
                  {notice}
                </div>
              )}
            </>
          ) : (
            <>
              <h2>
                <ShieldCheck /> 已确认政策
              </h2>
              <ProductFacts o={o} />
              {draft.error && <p className="warn">{draft.error}</p>}
              <button
                className="link"
                onClick={() => go({ ...nav, page: 'sales', tab: 2, id })}
              >
                查看办理须知
                <ArrowRight />
              </button>
            </>
          )}
        </div>
      </div>
    </>
  )
}
export function Question({ offer }: { offer: Offer }) {
  const { api, run } = useWork()
  const [q, input] = useState(''),
    [a, result] = useState<Answer>(),
    [copied, done] = useState(false)
  const id = offer.id
  const ask = (s: string) =>
    run('检索当前版本条款', async () => {
      result(undefined)
      input(s)
      done(false)
      result(await api<Answer>('ask', { id, question: s }))
    })
  return (
    <div className="questions">
      <div className="row prompts">
        {[
          '每月多少流量？',
          '提前注销要付钱吗？',
          '到期怎么收费？',
          '信号好吗？',
        ].map((s) => (
          <button className="outline" key={s} onClick={() => ask(s)}>
            {s}
          </button>
        ))}
      </div>
      <textarea
        aria-label="客户问题"
        value={q}
        maxLength={300}
        placeholder="客户想问什么？请勿输入姓名、手机号等个人信息。"
        rows={4}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && q.trim()) ask(q)
        }}
        onChange={(e) => {
          input(e.target.value)
          result(undefined)
        }}
      />
      <div className="spread">
        <small>{q.length} / 300</small>
        <button className="primary" disabled={!q.trim()} onClick={() => ask(q)}>
          查询政策依据
        </button>
      </div>
      {a && (
        <div className={a.known ? 'hint' : 'warn'}>
          <h3>{a.known ? '建议回复' : '请先向上游核实'}</h3>
          <p>{a.answer}</p>
          {a.known && (
            <>
              <button
                className="link"
                onClick={() =>
                  run('核实政策版本', async () => {
                    await api('verify', { id })
                    await navigator.clipboard.writeText(a.answer)
                    done(true)
                  })
                }
              >
                <Copy />
                {copied ? '已复制' : '复制回复'}
              </button>
              <small>
                依据 ·{' '}
                {a.evidence.some((x) => /^(旧号|网络)/.test(x))
                  ? '通用风险提示'
                  : offerName(offer) +
                    ' V' +
                    offer.revision +
                    ' · ' +
                    day(offer.at)}
              </small>
              {a.evidence.map((t) => (
                <small key={t}>{t}</small>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  )
}
function Notice({ o }: { o: Offer }) {
  const { run, api, now } = useWork()
  const [url, show] = useState(''),
    [when, time] = useState('')
  const p = o.review.plan
  const exportNotice = () =>
    run('核实并排版办理须知', async () => {
      const date = day(now)
      const img = url || (await noticeImage(p, date))
      await api('verify', { id: o.id })
      show(img)
      if (!url) time(date)
      else download(img, '办理须知-' + when)
    })
  return (
    <div className="two">
      <div>
        <h2>
          逐项讲解　<small>{o.checks.length} / 5 已说明</small>
        </h2>
        {outlines(p).map(([title, body], i) => (
          <label className="line tick" key={title}>
            <input
              type="checkbox"
              checked={o.checks.includes(i)}
              onChange={(e) => {
                const checked = e.target.checked
                  ? [...o.checks, i]
                  : o.checks.filter((n) => n !== i)
                run('记录讲解', async () => {
                  await api('checks', { id: o.id, checked })
                })
              }}
            />
            <span className="fill">
              <b>{title}</b>
              <small>{body}</small>
            </span>
          </label>
        ))}
        <div className="warn">
          仅记录代理讲解进度，客户需另行确认。未写明的费用或限制请先核实。
        </div>
      </div>
      <div>
        <h2>
          <FileCheck2 /> 办理须知卡
        </h2>
        <p>
          {offerName(o)} · V{o.revision}
        </p>
        {url && <img className="noticeImage" src={url} alt="办理须知预览" />}
        <button className="primary section" onClick={exportNotice}>
          {url ? '下载办理须知 PNG' : '预览办理须知'}
        </button>
        <small>{reminder}</small>
      </div>
    </div>
  )
}
function Compare({ o }: { o: Offer }) {
  const p = o.review.plan
  const [values, set] = useState(['', '', '', '', '', '', '']),
    [carrier, chooseCarrier] = useState(''),
    [confirmed, confirmFees] = useState(false),
    [editing, edit] = useState(true)
  const [old, , , fee, region, contract, linked] = values
  const { cost, issues } = assessSwitch(o, old, fee, {
      region,
      carrier,
      contract,
      linked,
      confirmed,
    }),
    diff = cost?.diff
  const data = (index: number, unit: string) =>
    values[index] ? values[index] + unit : '待核实'
  const metric = (unit: string) =>
    p.benefits
      .filter((b) => b.unit === unit)
      .map((b) => b.cycle + b.n + b.unit + b.label)
      .join('、') || '未提供'
  return (
    <>
      {editing && (
        <div className="form section">
          <div className="fields">
            <label>
              原运营商{p.fromCarrier && '（限' + p.fromCarrier + '）'}
              <select
                value={carrier}
                onChange={(e) => {
                  chooseCarrier(e.target.value)
                  confirmFees(false)
                }}
              >
                <option value="">待核实</option>
                {['中国联通', '中国电信', '中国移动', '中国广电'].map(
                  (name) => (
                    <option key={name}>{name}</option>
                  ),
                )}
              </select>
            </label>
            {[
              '当前月实付（元）',
              '每月通用流量（GB）',
              '每月通话（分钟）',
              '首年新增总费用（解约、宽带、副卡等，元）',
              '原号码归属地',
              '原合约与到期情况',
              '宽带、副卡等关联业务',
            ].map((t, i) => (
              <label key={t}>
                {t}
                <input
                  type={i >= 4 ? 'text' : 'number'}
                  maxLength={60}
                  min="0"
                  value={values[i]}
                  placeholder="待核实"
                  onChange={(e) => {
                    confirmFees(false)
                    set(values.map((x, k) => (k === i ? e.target.value : x)))
                  }}
                />
              </label>
            ))}
          </div>
          <label className="tick compact">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => confirmFees(e.target.checked)}
            />
            我已核实原月实付未来 12
            个月不变，合约和关联业务的全部新增费用均已计入。
          </label>
          <div className="row">
            <button
              className="outline"
              onClick={() => {
                confirmFees(false)
                chooseCarrier(
                  p.fromCarrier ||
                    (p.carrier === '中国联通' ? '中国移动' : '中国联通'),
                )
                set([
                  '69',
                  '30',
                  '200',
                  '300',
                  '北京',
                  '合约期内，解约费已计入',
                  '无额外费用',
                ])
              }}
            >
              填入试算示例
            </button>
            <button className="primary" onClick={() => edit(false)}>
              查看对比
            </button>
          </div>
        </div>
      )}
      <div className="two">
        <div>
          <div className="spread">
            <h2>套餐对比</h2>
            <button className="link" onClick={() => edit(true)}>
              修改数据
              <ArrowRight />
            </button>
          </div>
          <table>
            <thead>
              <tr>
                <th>比较项目</th>
                <th>当前套餐</th>
                <th>拟转套餐</th>
              </tr>
            </thead>
            <tbody>
              {[
                ['运营商', carrier || '待核实', p.carrier],
                ['月租', data(0, ' 元'), priceText(p)],
                ['流量', data(1, 'GB 通用'), metric('GB')],
                ['通话', data(2, ' 分钟'), metric('分钟')],
                [
                  '12 个月月租',
                  cost ? cost.old + ' 元' : '待核实',
                  cost ? cost.next + ' 元' : '待核实',
                ],
                ['切换成本', '—', data(3, ' 元')],
                [
                  '首年总支出',
                  cost ? cost.old + ' 元' : '待核实',
                  cost ? cost.sum + ' 元' : '待核实',
                ],
              ].map((r) => (
                <tr key={r[0]}>
                  {r.map((x, i) => (
                    <td key={i}>{x}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            按 12
            个月实付试算。新增总费用含首年关联业务变更成本，缺失费用请留空。
          </p>
        </div>
        <div>
          <h2>首年费用变化</h2>
          <div className="count amber">
            {diff === undefined
              ? '待核实'
              : diff === 0
                ? '支出相同'
                : (diff > 0 ? '多花 ' : '少花 ') + Math.abs(diff) + ' 元'}
          </div>
          <h3>原号码归属地 · {region || '待核实'}</h3>
          <p>以核实后的费用、权益和携出资格为准。不承诺能转或网速提升。</p>
          <small>原合约 · {contract || '待核实'}</small>
          <small>关联业务 · {linked || '待核实'}</small>
          {!cost && <p className="warn">{issues.join('。')}。</p>}
          <div className="splitTitle">
            <h2>办理前核对</h2>
          </div>
          {[
            '核实号码归属地和携出资格',
            '确认合约与解约费用',
            '核实宽带、副卡及原套餐权益',
          ].map((t) => (
            <label className="tick compact" key={t}>
              <input type="checkbox" />
              {t}
            </label>
          ))}
        </div>
      </div>
    </>
  )
}
export function Sales() {
  const { policies, nav, group, go } = useWork()
  const o = current(policies, group, nav.id)
  useAssistantPage({ id: o?.id })
  const [tab, choose] = useState(nav.tab ?? 0)
  return (
    <>
      <Heading title="售前助手">
        <small className="row">
          <LockKeyhole />
          仅内部分析
        </small>
      </Heading>
      <Selection o={o} />
      <Tabs
        values={['政策答疑', '携转对比', '办理须知']}
        value={tab}
        onChange={choose}
      />
      {o && (
        <div className="section" key={o.id}>
          {tab === 0 ? (
            <div className="two">
              <div>
                <h2>
                  <MessageCircleQuestion /> 客户咨询
                </h2>
                <Question offer={o} />
              </div>
              <div>
                <h2>
                  <ShieldCheck /> 当前依据
                </h2>
                <ProductFacts o={o} />
                <button className="link" onClick={() => choose(2)}>
                  查看办理须知
                  <ArrowRight />
                </button>
              </div>
            </div>
          ) : tab === 1 ? (
            <>
              {isPort(o.review.plan) ? (
                <>
                  <Compare o={o} />
                  <button className="primary section" onClick={() => choose(2)}>
                    查看办理须知
                    <ArrowRight />
                  </button>
                </>
              ) : (
                <div className="empty">
                  <p>请先选择携号转网政策。</p>
                  {policies.some((t) => isPort(t.review.plan)) ? (
                    <button
                      className="link"
                      onClick={() =>
                        go({
                          page: 'sales',
                          id: policies.find((t) => isPort(t.review.plan))!.id,
                          tab: 1,
                        })
                      }
                    >
                      切换到携转政策
                    </button>
                  ) : (
                    <button
                      className="link"
                      onClick={() => go({ page: 'edit' })}
                    >
                      录入政策
                    </button>
                  )}
                </div>
              )}
            </>
          ) : (
            <Notice o={o} />
          )}
        </div>
      )}
    </>
  )
}
